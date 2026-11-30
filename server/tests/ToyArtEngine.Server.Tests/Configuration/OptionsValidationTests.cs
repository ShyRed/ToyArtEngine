using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Configuration;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Configuration;

/// <summary>SRV-20, SEC-10, S6: every option rule, all problems in one TAE8503, signing key resolution.</summary>
public sealed class OptionsValidationTests
{
    [Theory]
    [InlineData("Testing")]
    [InlineData("Production")]
    public void DefaultOptionsAreValidOutsideDevelopment(string environment)
    {
        Assert.Empty(ToyArtOptionsValidator.Collect(new ToyArtOptions(), new FakeEnvironment(environment)));
    }

    [Fact]
    public void EveryRuleIsReportedWithItsPath()
    {
        var options = new ToyArtOptions
        {
            MaxPlayersPerRoom = 0,
            TickRateHz = -1,
            Storage = { DatabasePath = " " },
            Auth =
            {
                SigningKey = "not base64!",
                PreviousSigningKey = Convert.ToBase64String(new byte[16]),
                AccessTokenLifetime = TimeSpan.Zero,
                RefreshTokenLifetime = TimeSpan.FromDays(-1),
                PasswordIterations = 599_999,
                PasswordMinLength = 9,
                LockoutThreshold = 0,
            },
            Project = { Id = "Bad_Id", Storage = "cloud" },
            Uploads = { MaxBytes = 0, MaxImageDimension = 0 },
            RateLimits = { PerIpPerMinute = 0, AuthPerIpPerMinute = 0, PerAccountPerMinute = 0, UploadsPerAccountPerMinute = 0 },
            Dev = { ViteUrl = "localhost:5173" },
        };

        var paths = ToyArtOptionsValidator.Collect(options, new FakeEnvironment("Production")).Select(problem => problem.Path).ToList();

        string[] expected =
        [
            "MaxPlayersPerRoom", "TickRateHz", "Storage:DatabasePath", "Auth:SigningKey", "Auth:PreviousSigningKey",
            "Auth:AccessTokenLifetime", "Auth:RefreshTokenLifetime", "Auth:PasswordIterations", "Auth:PasswordMinLength",
            "Auth:LockoutThreshold", "Project:Id", "Project:Storage", "Uploads:MaxBytes", "Uploads:MaxImageDimension",
            "RateLimits:PerIpPerMinute", "RateLimits:AuthPerIpPerMinute", "RateLimits:PerAccountPerMinute",
            "RateLimits:UploadsPerAccountPerMinute", "Dev:ViteUrl",
        ];
        Assert.Equal(expected, paths);
    }

    [Fact]
    public void FilesModeNeedsAContentRoot()
    {
        var development = new FakeEnvironment("Development");
        var explicitFiles = new ToyArtOptions { Project = { Storage = ProjectStorageModes.Files } };

        Assert.Contains(ToyArtOptionsValidator.Collect(new ToyArtOptions(), development), problem => problem.Path == "Project:ContentRoot");
        Assert.Contains(ToyArtOptionsValidator.Collect(explicitFiles, new FakeEnvironment("Production")), problem => problem.Path == "Project:ContentRoot");
        Assert.Empty(ToyArtOptionsValidator.Collect(new ToyArtOptions { Project = { ContentRoot = "content" } }, development));
    }

    [Fact]
    public async Task StartupFailsWithOneTae8503ListingEveryProblem()
    {
        var error = await Assert.ThrowsAsync<ToyArtException>(() => EngineApp.StartAsync(settings: new Dictionary<string, string?>
        {
            ["ToyArt:Auth:PasswordIterations"] = "1000",
            ["ToyArt:Project:Id"] = "UPPER",
            ["ToyArt:Uploads:MaxBytes"] = "-5",
        }));

        Assert.Equal(ToyArtErrorCodes.InvalidServerOptions, error.Code);
        Assert.Contains("- Auth:PasswordIterations: must be at least 600000, got 1000", error.Message, StringComparison.Ordinal);
        Assert.Contains("- Project:Id:", error.Message, StringComparison.Ordinal);
        Assert.Contains("- Uploads:MaxBytes:", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task TheConfigureCallbackRunsAfterBindingAndIsValidatedToo()
    {
        var error = await Assert.ThrowsAsync<ToyArtException>(() => EngineApp.StartAsync(configure: options => options.Auth.PasswordMinLength = 4));

        Assert.Contains("- Auth:PasswordMinLength:", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ProductionWithoutASigningKeyFailsWithTae8501()
    {
        var error = await Assert.ThrowsAsync<ToyArtException>(() => EngineApp.StartAsync(
            "Production",
            new Dictionary<string, string?> { ["ToyArt:Auth:SigningKey"] = null }));

        Assert.Equal(ToyArtErrorCodes.MissingSigningKey, error.Code);
        Assert.Contains("TOYART__AUTH__SIGNINGKEY", error.Message, StringComparison.Ordinal);
        Assert.Contains("openssl rand -base64 32", error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("Development")]
    [InlineData("Testing")]
    public async Task DevelopmentAndTestingGenerateAnEphemeralKeyWithOneWarning(string environment)
    {
        await using var app = await EngineApp.StartAsync(
            environment,
            new Dictionary<string, string?> { ["ToyArt:Auth:SigningKey"] = null, ["ToyArt:Dev:ViteCommand"] = "" });

        var keys = app.Service<SigningKeyResolver>();
        Assert.True(keys.IsEphemeral);
        Assert.Equal(SigningKeyResolver.EphemeralKeyBytes, keys.CurrentKey.Length);
        var warning = Assert.Single(app.Logs.Lines, line => line.Category == ToyArtLogCategories.Auth && line.Level == LogLevel.Warning);
        Assert.Contains("refresh cookies do", warning.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(Convert.ToBase64String(keys.CurrentKey), string.Join('\n', app.Logs.Lines.Select(line => line.Message)), StringComparison.Ordinal);
    }

    [Fact]
    public async Task AConfiguredKeyIsUsedAsIs()
    {
        await using var app = await EngineApp.StartAsync("Production");

        var keys = app.Service<SigningKeyResolver>();
        Assert.False(keys.IsEphemeral);
        Assert.Equal(Convert.FromBase64String(ToyArtTestHost.SigningKey), keys.CurrentKey);
        Assert.Null(keys.PreviousKey);
    }

    [Fact]
    public void TheEnvironmentVariableFormBindsTheSigningKey()
    {
        // A unique prefix keeps this test's process-wide variable away from every other host.
        var prefix = "TOYARTTEST" + Guid.NewGuid().ToString("N")[..8].ToUpperInvariant() + "_";
        var key = Convert.ToBase64String(Enumerable.Range(1, 32).Select(value => (byte)value).ToArray());
        Environment.SetEnvironmentVariable(prefix + "TOYART__AUTH__SIGNINGKEY", key);
        Environment.SetEnvironmentVariable(prefix + "toyart__project__id", "env-project");
        try
        {
            var configuration = new ConfigurationBuilder().AddEnvironmentVariables(prefix).Build();
            var options = new ToyArtOptions();
            configuration.GetSection(ToyArtOptions.SectionName).Bind(options);

            Assert.Equal(key, options.Auth.SigningKey);
            Assert.Equal("env-project", options.Project.Id);
        }
        finally
        {
            Environment.SetEnvironmentVariable(prefix + "TOYART__AUTH__SIGNINGKEY", null);
            Environment.SetEnvironmentVariable(prefix + "toyart__project__id", null);
        }
    }

    [Fact]
    public void AShortOrMalformedKeyIsRejected()
    {
        var environment = new FakeEnvironment("Production");
        var shortKey = new ToyArtOptions { Auth = { SigningKey = Convert.ToBase64String(new byte[31]) } };
        var goodKey = new ToyArtOptions { Auth = { SigningKey = Convert.ToBase64String(new byte[32]) } };

        Assert.Contains(ToyArtOptionsValidator.Collect(shortKey, environment), problem => problem.Message.Contains("at least 32 bytes", StringComparison.Ordinal));
        Assert.Empty(ToyArtOptionsValidator.Collect(goodKey, environment));
    }

    private sealed class FakeEnvironment(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;

        public string ApplicationName { get; set; } = "Tests";

        public string ContentRootPath { get; set; } = Path.GetTempPath();

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
