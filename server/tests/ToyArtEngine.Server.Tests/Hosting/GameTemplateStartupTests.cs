using System.Net;
using System.Text.Json;
using ToyArtEngine.Server.Configuration;
using ToyArtEngine.Server.Projects;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Hosting;

/// <summary>
/// The <c>dotnet new toyart-game</c> Server starts with the README's <c>dotnet run --project Server</c>:
/// its launch profile picks Development (the ephemeral signing key, no TAE8501) on the README's URL,
/// and its Development settings name the content folder files mode needs.
/// </summary>
public sealed class GameTemplateStartupTests
{
    private const string TemplateServer = "templates/content/toyart-game/Server";

    [Fact]
    public void TheLaunchProfileRunsDevelopmentOnTheReadmeUrl()
    {
        using var launch = JsonDocument.Parse(File.ReadAllText(RepoPaths.Combine(TemplateServer + "/Properties/launchSettings.json")));
        var profile = launch.RootElement.GetProperty("profiles").EnumerateObject().Single().Value;

        Assert.Equal("Project", profile.GetProperty("commandName").GetString());
        Assert.Equal("Development", profile.GetProperty("environmentVariables").GetProperty("ASPNETCORE_ENVIRONMENT").GetString());
        var url = profile.GetProperty("applicationUrl").GetString()!;
        Assert.Contains($"dotnet run --project Server    # {url}/healthz", File.ReadAllText(RepoPaths.Combine("templates/content/toyart-game/README.md")), StringComparison.Ordinal);
    }

    [Fact]
    public async Task TheTemplateSettingsStartInDevelopmentWithoutASigningKey()
    {
        await using var app = await EngineApp.StartAsync(
            "Development",
            new Dictionary<string, string?>
            {
                // Only the template's own appsettings files decide these.
                ["ToyArt:Auth:SigningKey"] = null,
                ["ToyArt:Project:ContentRoot"] = null,
                ["ToyArt:Project:Id"] = null,
            },
            prepare: CopyTemplateSettings);
        using var client = app.CreateClient();

        using var health = await client.GetAsync(new Uri("/healthz", UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, health.StatusCode);
        Assert.True(app.Service<SigningKeyResolver>().IsEphemeral);
        var project = app.Service<ProjectContent>();
        Assert.True(project.IsFilesMode);
        Assert.Equal(Path.GetFullPath(Path.Combine(app.TempRoot, "..", "client", "content")), project.ContentRoot);
    }

    private static void CopyTemplateSettings(string contentRoot)
    {
        foreach (var name in new[] { "appsettings.json", "appsettings.Development.json" })
        {
            File.Copy(RepoPaths.Combine($"{TemplateServer}/{name}"), Path.Combine(contentRoot, name));
        }
    }
}
