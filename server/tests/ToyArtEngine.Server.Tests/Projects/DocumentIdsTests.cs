using System.Text.RegularExpressions;
using ToyArtEngine.Server.Projects;
using Xunit;

namespace ToyArtEngine.Server.Tests.Projects;

/// <summary>
/// The C# Asset ID rule mirrors <c>isAssetId</c> in <c>@toyart/assets</c>: every prefix of the TS
/// <c>ASSET_ID_PATTERN</c> (read from the linked <c>asset_id.ts</c>) is an Asset ID here too, so the
/// asset routes answer a <c>recipe.*</c> or <c>table.*</c> id with "not found", not "not an Asset ID".
/// </summary>
public sealed partial class DocumentIdsTests
{
    [Fact]
    public void EveryTypeScriptAssetIdPrefixIsAnAssetId()
    {
        var source = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "TestData", "asset_id.ts"));
        var match = TsPatternPrefixes().Match(source);
        Assert.True(match.Success, "ASSET_ID_PATTERN not found in asset_id.ts");
        var prefixes = match.Groups["prefixes"].Value.Split('|');
        Assert.Contains("recipe", prefixes);
        foreach (var prefix in prefixes)
        {
            Assert.True(DocumentIds.IsAssetId(prefix + ".toy-car"), $"'{prefix}.toy-car' is an Asset ID in TS but not in C#");
        }
    }

    [Theory]
    [InlineData("recipe.tree-tall-pine", true)]
    [InlineData("table.loot-common", true)]
    [InlineData("mesh.toy-car", true)]
    [InlineData("sound.toy-car", false)]
    [InlineData("recipe.Tree", false)]
    [InlineData("recipe.", false)]
    public void IsAssetIdFollowsThePattern(string text, bool expected) =>
        Assert.Equal(expected, DocumentIds.IsAssetId(text));

    [GeneratedRegex(@"ASSET_ID_PATTERN: RegExp =\s*/\^\((?<prefixes>[a-z|]+)\)")]
    private static partial Regex TsPatternPrefixes();
}
