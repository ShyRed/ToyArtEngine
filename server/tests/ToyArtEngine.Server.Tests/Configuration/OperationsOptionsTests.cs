using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using ToyArtEngine.Server.Configuration;
using Xunit;

namespace ToyArtEngine.Server.Tests.Configuration;

/// <summary>M17 contract §3: the Hosting, Admin, Backups and Audit options, their defaults and their TAE8503 rules.</summary>
public sealed class OperationsOptionsTests
{
    private const string LongKey = "0123456789abcdef0123456789abcdef";

    [Fact]
    public void TheDefaultsMatchTheContract()
    {
        var options = new ToyArtOptions();

        Assert.Null(options.Hosting.ForwardedHeaders);
        Assert.Empty(options.Hosting.KnownProxies);
        Assert.Empty(options.Hosting.KnownNetworks);
        Assert.False(options.Hosting.HttpsRedirect);
        Assert.True(options.Hosting.LogLanUrls);
        Assert.True(options.Admin.Enabled);
        Assert.Null(options.Admin.Port);
        Assert.Empty(options.Admin.ApiKeys);
        Assert.Equal(1L << 30, options.Admin.MaxImportBytes);
        Assert.Null(options.Backups.Enabled);
        Assert.Equal("toyart-backups", options.Backups.Directory);
        Assert.Equal(TimeSpan.FromHours(6), options.Backups.Interval);
        Assert.Equal(7, options.Backups.Keep);
        Assert.Null(options.Backups.RestoreFrom);
        Assert.Equal(90, options.Audit.RetentionDays);
        Assert.Empty(ToyArtOptionsValidator.Collect(options, new FakeEnvironment()));
    }

    [Fact]
    public void ValidValuesPass()
    {
        var options = new ToyArtOptions
        {
            Hosting = { KnownProxies = ["10.0.0.2", "::1"], KnownNetworks = ["172.16.0.0/12", "fd00::/8"] },
            Admin =
            {
                Port = 5081,
                MaxImportBytes = 1L << 20,
                ApiKeys = [new() { Name = "metrics", Key = LongKey }, new() { Name = "ci-1", Key = LongKey + "x" }],
            },
            Backups = { Interval = TimeSpan.FromMinutes(1), Keep = 1 },
            Audit = { RetentionDays = 0 },
        };

        Assert.Empty(ToyArtOptionsValidator.Collect(options, new FakeEnvironment()));
    }

    [Fact]
    public void EveryRuleIsReportedWithItsPath()
    {
        var options = new ToyArtOptions
        {
            Hosting = { KnownProxies = ["10.0.0.2", "not-an-ip"], KnownNetworks = ["172.16.0.0"] },
            Admin =
            {
                Port = 70000,
                MaxImportBytes = 1000,
                ApiKeys =
                [
                    new() { Name = "Metrics", Key = LongKey },
                    new() { Name = "ci", Key = LongKey },
                    new() { Name = "ci", Key = "short-secret-value" },
                ],
            },
            Backups = { Directory = " ", Interval = TimeSpan.FromSeconds(30), Keep = 0 },
            Audit = { RetentionDays = -1 },
        };

        var problems = ToyArtOptionsValidator.Collect(options, new FakeEnvironment());
        var paths = problems.Select(problem => problem.Path).ToList();

        Assert.Equal(
            [
                "Hosting:KnownProxies:1",
                "Hosting:KnownNetworks:0",
                "Admin:Port",
                "Admin:MaxImportBytes",
                "Admin:ApiKeys:0:Name",
                "Admin:ApiKeys:2:Name",
                "Admin:ApiKeys:2:Key",
                "Backups:Directory",
                "Backups:Interval",
                "Backups:Keep",
                "Audit:RetentionDays",
            ],
            paths);
        Assert.DoesNotContain(problems, problem => problem.Message.Contains("short-secret-value", StringComparison.Ordinal));
        Assert.DoesNotContain(problems, problem => problem.Message.Contains(LongKey, StringComparison.Ordinal));
    }

    [Fact]
    public void TheSectionsBindFromConfiguration()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ToyArt:Hosting:ForwardedHeaders"] = "true",
                ["ToyArt:Hosting:KnownNetworks:0"] = "172.16.0.0/12",
                ["ToyArt:Admin:Port"] = "5081",
                ["ToyArt:Admin:ApiKeys:0:Name"] = "metrics",
                ["ToyArt:Admin:ApiKeys:0:Key"] = LongKey,
                ["ToyArt:Backups:Interval"] = "01:00:00",
                ["ToyArt:Backups:RestoreFrom"] = "toyart-backups/20261201T000000Z",
                ["ToyArt:Audit:RetentionDays"] = "30",
            })
            .Build();

        var options = new ToyArtOptions();
        configuration.GetSection(ToyArtOptions.SectionName).Bind(options);

        Assert.True(options.Hosting.ForwardedHeaders);
        Assert.Equal(["172.16.0.0/12"], options.Hosting.KnownNetworks);
        Assert.Equal(5081, options.Admin.Port);
        Assert.Equal("metrics", Assert.Single(options.Admin.ApiKeys).Name);
        Assert.Equal(TimeSpan.FromHours(1), options.Backups.Interval);
        Assert.Equal("toyart-backups/20261201T000000Z", options.Backups.RestoreFrom);
        Assert.Equal(30, options.Audit.RetentionDays);
    }

    private sealed class FakeEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Testing";

        public string ApplicationName { get; set; } = "Tests";

        public string ContentRootPath { get; set; } = Path.GetTempPath();

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
