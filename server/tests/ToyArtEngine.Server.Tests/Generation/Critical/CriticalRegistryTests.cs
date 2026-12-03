using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>M12 contract §4.1, M13 §14.1: registration through DI, unique (name, version) pairs (TAE8942), sorted catalog order.</summary>
public sealed class CriticalRegistryTests
{
    [Fact]
    public void AddCriticalGeneratorRegistersSingletonsTheRegistrySortsByName()
    {
        var services = new ServiceCollection();
        services.AddCriticalGenerator<ZetaGenerator>();
        services.AddCriticalGenerator<AlphaGenerator>();
        services.AddSingleton<CriticalGeneratorRegistry>();
        using var provider = services.BuildServiceProvider();

        var registry = provider.GetRequiredService<CriticalGeneratorRegistry>();

        Assert.Equal(["alpha", "zeta"], registry.All.Select(generator => generator.Name));
        Assert.True(registry.TryGet("zeta", out var zeta));
        Assert.Same(zeta, provider.GetServices<ICriticalGenerator>().Single(generator => generator.Name == "zeta"));
        Assert.False(registry.TryGet("beta", out _));
    }

    [Fact]
    public void TwoVersionsOfOneGeneratorAreBothRegisteredAndTheNewestIsTheDefault()
    {
        var registry = new CriticalGeneratorRegistry([new OtherAlphaGenerator(), new AlphaGenerator(), new ZetaGenerator()]);

        Assert.Equal(["alpha@1", "alpha@2", "zeta@1"], registry.All.Select(generator => $"{generator.Name}@{generator.Version}"));
        Assert.Equal(["alpha@2", "zeta@1"], registry.LatestVersions.Select(generator => $"{generator.Name}@{generator.Version}"));
        Assert.True(registry.TryGet("alpha", 1, out var first));
        Assert.Equal(1, first.Version);
        Assert.True(registry.TryGet("alpha", out var newest));
        Assert.Equal(2, newest.Version);
        Assert.Same(newest, registry.Latest("alpha"));
        Assert.False(registry.TryGet("alpha", 3, out _));
        Assert.True(registry.IsRegistered("alpha", 1));
        Assert.Null(registry.Latest("beta"));
    }

    [Fact]
    public void TwoGeneratorsWithOneNameAndVersionAreTae8942()
    {
        var services = new ServiceCollection();
        services.AddCriticalGenerator<AlphaGenerator>();
        services.AddCriticalGenerator<SameAlphaGenerator>();
        services.AddSingleton<CriticalGeneratorRegistry>();
        using var provider = services.BuildServiceProvider();

        var error = Assert.Throws<ToyArtException>(() => provider.GetRequiredService<CriticalGeneratorRegistry>());

        Assert.Equal(ToyArtErrorCodes.DuplicateCriticalGenerator, error.Code);
        Assert.Contains(nameof(AlphaGenerator), error.Message, StringComparison.Ordinal);
        Assert.Contains(nameof(SameAlphaGenerator), error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("BoulderField")]
    [InlineData("boulder-field")]
    [InlineData("")]
    [InlineData("aGeneratorNameThatIsFarLongerThanTheSixtyFourCharactersCriticalOutputHolds")]
    public void ANameThatIsNotCamelCaseOrTooLongIsRefusedAtStart(string name)
    {
        var error = Assert.Throws<ToyArtException>(() => new CriticalGeneratorRegistry([new FakeGenerator(name)]));

        Assert.Equal(ToyArtErrorCodes.DuplicateCriticalGenerator, error.Code);
        Assert.Contains("camelCase name of at most 64 characters", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void ACamelCaseNameOfSixtyFourCharactersIsAccepted()
    {
        var name = "a" + new string('b', 63);

        Assert.True(new CriticalGeneratorRegistry([new FakeGenerator(name)]).TryGet(name, out _));
    }

    private sealed class AlphaGenerator() : FakeGenerator("alpha");

    private sealed class OtherAlphaGenerator() : FakeGenerator("alpha", version: 2);

    private sealed class SameAlphaGenerator() : FakeGenerator("alpha");

    private sealed class ZetaGenerator() : FakeGenerator("zeta");
}
