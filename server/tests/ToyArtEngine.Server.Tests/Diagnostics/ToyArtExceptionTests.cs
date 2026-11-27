using ToyArtEngine.Server.Diagnostics;
using Xunit;

namespace ToyArtEngine.Server.Tests.Diagnostics;

/// <summary>DEV-12: ToyArtException uses the same message layout and docs anchors as the TS ToyArtError.</summary>
public sealed class ToyArtExceptionTests
{
    [Fact]
    public void MessageHasTheSharedLayout()
    {
        var error = new ToyArtException("TAE1301", "Invalid Seed part", "what happened.", "why.", "fix.");

        Assert.Equal(
            "TAE1301 Invalid Seed part: what happened.\nWhy: why.\nFix: fix.\nDocs: docs/errors.md#tae1301",
            error.Message);
        Assert.Equal("TAE1301", error.Code);
        Assert.Equal("Invalid Seed part", error.Title);
        Assert.Equal("what happened.", error.What);
        Assert.Equal("why.", error.Why);
        Assert.Equal("fix.", error.Fix);
        Assert.Equal("docs/errors.md#tae1301", error.Docs);
    }
}
