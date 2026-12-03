using ToyArtEngine.Server.Diagnostics;
using Xunit;

namespace ToyArtEngine.Server.Tests.Diagnostics;

/// <summary>DEV-11: C# log categories mirror the TS categories one to one with the "ToyArtEngine." prefix.</summary>
public sealed class ToyArtLogCategoriesTests
{
    [Fact]
    public void EveryCategoryFollowsThePrefixRule()
    {
        foreach (var (tsCategory, name) in ToyArtLogCategories.All)
        {
            Assert.Equal(ToyArtLogCategories.ForCategory(tsCategory), name);
            Assert.StartsWith(ToyArtLogCategories.Prefix, name, StringComparison.Ordinal);
        }
    }

    [Fact]
    public void EngineCategoriesMatchTheTsLogger()
    {
        // The engine categories of getLogger() in @toyart/core, plus the server-side ones.
        string[] tsCategories =
        [
            "core", "events", "render", "input", "style", "animation", "engine", "game", "level", "net", "generation",
            "server", "auth", "storage", "assets", "realtime", "rooms", "openWorld",
        ];

        Assert.Equal(tsCategories.Order(StringComparer.Ordinal), ToyArtLogCategories.All.Keys.Order(StringComparer.Ordinal));
        Assert.Equal("ToyArtEngine.Render", ToyArtLogCategories.Render);
        Assert.Equal("ToyArtEngine.Net", ToyArtLogCategories.Net);
        Assert.Equal("ToyArtEngine.Generation", ToyArtLogCategories.Generation);
        Assert.Equal("ToyArtEngine.Server", ToyArtLogCategories.Server);
        Assert.Equal("ToyArtEngine.Auth", ToyArtLogCategories.Auth);
        Assert.Equal("ToyArtEngine.Storage", ToyArtLogCategories.Storage);
        Assert.Equal("ToyArtEngine.Assets", ToyArtLogCategories.Assets);
        Assert.Equal("ToyArtEngine.Realtime", ToyArtLogCategories.Realtime);
        Assert.Equal("ToyArtEngine.Rooms", ToyArtLogCategories.Rooms);
        Assert.Equal("ToyArtEngine.OpenWorld", ToyArtLogCategories.OpenWorld);
    }

    [Fact]
    public void PluginCategoriesUseTheSameRule()
    {
        Assert.Equal("ToyArtEngine.Hello", ToyArtLogCategories.ForCategory("hello"));
    }
}
