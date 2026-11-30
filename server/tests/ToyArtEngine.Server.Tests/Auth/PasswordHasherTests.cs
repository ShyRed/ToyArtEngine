using ToyArtEngine.Server.Auth;
using Xunit;

namespace ToyArtEngine.Server.Tests.Auth;

/// <summary>PBKDF2-HMAC-SHA256 hashes (§9.2, S3).</summary>
public sealed class PasswordHasherTests
{
    [Fact]
    public void HashesHaveTheStoredFormWith600000IterationsA16ByteSaltAndA32ByteKey()
    {
        var hash = PasswordHasher.Hash("a long secret value", 600_000);

        var parts = hash.Split('$');
        Assert.Equal(4, parts.Length);
        Assert.Equal("pbkdf2-sha256", parts[0]);
        Assert.Equal("600000", parts[1]);
        Assert.Equal(16, Convert.FromBase64String(parts[2]).Length);
        Assert.Equal(32, Convert.FromBase64String(parts[3]).Length);
        Assert.DoesNotContain("a long secret value", hash, StringComparison.Ordinal);
    }

    [Fact]
    public void TheSamePasswordGetsADifferentSaltEveryTime()
    {
        Assert.NotEqual(PasswordHasher.Hash("same password", 1000), PasswordHasher.Hash("same password", 1000));
    }

    [Fact]
    public void VerifyAcceptsTheRightPasswordOnly()
    {
        var hash = PasswordHasher.Hash("right password", 1000);

        Assert.True(PasswordHasher.Verify("right password", hash, 1000).Matches);
        Assert.False(PasswordHasher.Verify("wrong password", hash, 1000).Matches);
        Assert.False(PasswordHasher.Verify("Right password", hash, 1000).Matches);
    }

    [Fact]
    public void PasswordsAreComparedByteExactWithoutNormalization()
    {
        // "é" precomposed (U+00E9) and decomposed (e + U+0301) are different passwords.
        const string Precomposed = "café au lait";
        const string Decomposed = "café au lait";
        var hash = PasswordHasher.Hash(Precomposed, 1000);

        Assert.True(PasswordHasher.Verify(Precomposed, hash, 1000).Matches);
        Assert.False(PasswordHasher.Verify(Decomposed, hash, 1000).Matches);
    }

    [Fact]
    public void AHashWithFewerIterationsThanConfiguredAsksForARehash()
    {
        var hash = PasswordHasher.Hash("right password", 1000);

        Assert.Equal(new PasswordVerification(true, true), PasswordHasher.Verify("right password", hash, 2000));
        Assert.Equal(new PasswordVerification(true, false), PasswordHasher.Verify("right password", hash, 1000));
        Assert.Equal(new PasswordVerification(false, false), PasswordHasher.Verify("wrong password", hash, 2000));
    }

    [Theory]
    [InlineData("")]
    [InlineData("plain")]
    [InlineData("pbkdf2-sha256$abc$AAAA$AAAA")]
    [InlineData("pbkdf2-sha256$1000$***$AAAA")]
    [InlineData("bcrypt$1000$AAAA$AAAA")]
    public void AMalformedHashNeverMatches(string storedHash)
    {
        Assert.False(PasswordHasher.Verify("anything", storedHash, 1000).Matches);
    }

    [Fact]
    public void TheDummyHashUsesTheMinimumIterationsAndMatchesNoTypicalPassword()
    {
        Assert.Equal(PasswordHasher.MinimumIterations, PasswordHasher.IterationsOf(PasswordHasher.DummyHash));
        Assert.False(PasswordHasher.Verify("", PasswordHasher.DummyHash, PasswordHasher.MinimumIterations).Matches);
    }
}
