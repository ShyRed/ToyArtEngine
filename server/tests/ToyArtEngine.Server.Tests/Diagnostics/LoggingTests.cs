using Microsoft.Extensions.Logging.Console;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Diagnostics;

/// <summary>SRV-19: JSON console logs outside Development (UTC ISO timestamps), the simple console in Development, the switch wins.</summary>
public sealed class LoggingTests
{
    [Theory]
    [InlineData("Production", null, ConsoleFormatterNames.Json)]
    [InlineData("Testing", null, ConsoleFormatterNames.Json)]
    [InlineData("Development", null, ConsoleFormatterNames.Simple)]
    [InlineData("Development", "true", ConsoleFormatterNames.Json)]
    [InlineData("Production", "false", ConsoleFormatterNames.Simple)]
    public async Task TheConsoleFormatFollowsTheEnvironmentAndTheSwitch(string environment, string? json, string formatter)
    {
        await using var app = await EngineApp.StartAsync(environment, new Dictionary<string, string?>
        {
            ["ToyArt:Logging:Json"] = json,
            ["ToyArt:Dev:ViteCommand"] = "",
        });

        Assert.Equal(formatter, app.Service<IOptionsMonitor<ConsoleLoggerOptions>>().CurrentValue.FormatterName);
        if (formatter == ConsoleFormatterNames.Json)
        {
            var options = app.Service<IOptionsMonitor<JsonConsoleFormatterOptions>>().CurrentValue;
            Assert.True(options.UseUtcTimestamp);
            Assert.Equal("yyyy-MM-ddTHH:mm:ss.fffZ", options.TimestampFormat);
        }
    }
}
