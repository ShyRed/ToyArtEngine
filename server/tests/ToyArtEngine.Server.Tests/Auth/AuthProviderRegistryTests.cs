using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Diagnostics;
using Xunit;

namespace ToyArtEngine.Server.Tests.Auth;

/// <summary>Provider names (§9.3): invalid or duplicate names stop startup with TAE8503.</summary>
public sealed class AuthProviderRegistryTests
{
    [Fact]
    public void ProvidersAreFoundByNameAndListedSorted()
    {
        var registry = new AuthProviderRegistry([new NamedProvider("password"), new NamedProvider("github")]);

        Assert.Equal("github", registry.Find("github")?.Name);
        Assert.Null(registry.Find("GitHub"));
        Assert.Equal(["github", "password"], registry.Names);
    }

    [Fact]
    public void DuplicateNamesThrowTae8503()
    {
        var error = Assert.Throws<ToyArtException>(() => new AuthProviderRegistry([new NamedProvider("password"), new NamedProvider("password")]));

        Assert.Equal("TAE8503", error.Code);
        Assert.Contains("registered twice", error.What, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("")]
    [InlineData("Password")]
    [InlineData("1st")]
    [InlineData("with space")]
    [InlineData("a23456789012345678901234567890123")]
    public void InvalidNamesThrowTae8503(string name)
    {
        var error = Assert.Throws<ToyArtException>(() => new AuthProviderRegistry([new NamedProvider(name)]));

        Assert.Equal("TAE8503", error.Code);
    }

    private sealed class NamedProvider(string name) : IAuthProvider
    {
        public string Name => name;

        public ValueTask<AuthProviderResult> SignInAsync(AuthProviderRequest request, CancellationToken cancellationToken) =>
            ValueTask.FromResult(AuthProviderResult.Failure("TAE8601"));
    }
}
