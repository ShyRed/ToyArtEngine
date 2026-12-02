using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>M12 contract §4.1: registration through DI, unique names (TAE8942), sorted catalog order.</summary>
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
    public void TwoGeneratorsWithOneNameAreTae8942()
    {
        var services = new ServiceCollection();
        services.AddCriticalGenerator<AlphaGenerator>();
        services.AddCriticalGenerator<OtherAlphaGenerator>();
        services.AddSingleton<CriticalGeneratorRegistry>();
        using var provider = services.BuildServiceProvider();

        var error = Assert.Throws<ToyArtException>(() => provider.GetRequiredService<CriticalGeneratorRegistry>());

        Assert.Equal(ToyArtErrorCodes.DuplicateCriticalGenerator, error.Code);
        Assert.Contains(nameof(AlphaGenerator), error.Message, StringComparison.Ordinal);
        Assert.Contains(nameof(OtherAlphaGenerator), error.Message, StringComparison.Ordinal);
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

    private sealed class ZetaGenerator() : FakeGenerator("zeta");
}
