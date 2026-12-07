using System.Reflection;

namespace ToyGame.Server.Tests;

/// <summary>Where the Game's Content Folder (<c>client/content/</c>) is, for <c>RoomFixtureOptions.ContentRoot</c>.</summary>
public static class GameContent
{
    /// <summary>
    /// The absolute path of <c>client/content/</c>, written into this assembly at build time by
    /// <c>ToyGame.Server.Tests.csproj</c>, so the tests find it from any working directory.
    /// </summary>
    public static string Root { get; } = typeof(GameContent).Assembly
        .GetCustomAttributes<AssemblyMetadataAttribute>()
        .Single(attribute => attribute.Key == "ToyGame.ContentRoot")
        .Value!;
}
