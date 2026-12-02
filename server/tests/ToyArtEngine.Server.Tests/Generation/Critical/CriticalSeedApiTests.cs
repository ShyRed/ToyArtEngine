using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Generation.Critical;
using Xunit;
using CriticalParams = ToyArtEngine.Server.Generation.Critical.CriticalParams;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>M12 contract §4, §10.5: the public Critical Generator types the Seed stage implements.</summary>
public sealed class CriticalSeedApiTests
{
    [Fact]
    public void BuiltInPayloadsEncodeAndDecodeByTypeAndTag()
    {
        var terrain = new TerrainData
        {
            Samples = 2,
            BaseMm = -500,
            StepMm = 1,
            Heights = [0, 0, 1, 0, 2, 0, 3, 0],
            Materials = [0, 1, 0, 1],
            MaterialNames = ["grass", "soil"],
        };

        var payload = CriticalPayload.From(terrain);
        var decoded = CriticalPayload.Decode(200, payload.Bytes);

        Assert.Equal(200, payload.DataTag);
        Assert.Same(terrain, payload.As<TerrainData>());
        Assert.Equal(64, payload.Hash.Length);
        Assert.Equal(payload.Hash, decoded.Hash);
        Assert.Equal(["grass", "soil"], decoded.As<TerrainData>().MaterialNames);
        Assert.Equal(201, CriticalPayload.From(new LayoutData { CellMm = 2000, Columns = 1, Rows = 1, Cells = [1] }).DataTag);
        Assert.Equal(202, CriticalPayload.From(new PlacementData()).DataTag);
    }

    [Fact]
    public void UnregisteredTypesTagsAndWrongCastsAreTae8943()
    {
        var payload = CriticalPayload.From(new PlacementData());

        Assert.Equal(ToyArtErrorCodes.CriticalDataTypeNotRegistered, Assert.Throws<CriticalGenerationException>(() => CriticalPayload.From(new LayoutRoom())).Code);
        Assert.Equal(ToyArtErrorCodes.CriticalDataTypeNotRegistered, Assert.Throws<CriticalGenerationException>(() => CriticalPayload.Decode(299, payload.Bytes)).Code);
        Assert.Equal(ToyArtErrorCodes.CriticalDataTypeNotRegistered, Assert.Throws<CriticalGenerationException>(() => payload.As<TerrainData>()).Code);
    }

    [Fact]
    public void RegisteringTheSameDescriptorTwiceIsAllowed() =>
        CriticalDataFormats.Register(EngineActions.TerrainDataDescriptor);

    [Fact]
    public void ParamsReadTheirKindsAndScaleNumbersHalfToEven()
    {
        using var document = JsonDocument.Parse("""{ "count": 4, "height": 2.25, "half": 0.5, "threeHalves": 1.5, "on": true, "kit": "kit.hedge", "list": [1] }""");
        var values = document.RootElement.EnumerateObject().ToDictionary(property => property.Name, property => property.Value.Clone(), StringComparer.Ordinal);
        var parameters = new CriticalParams(values, "{}");

        Assert.Equal(4, parameters.Integer("count"));
        Assert.Equal(2250, parameters.Scaled("height", 1000));
        Assert.Equal(0, parameters.Scaled("half", 1));
        Assert.Equal(2, parameters.Scaled("threeHalves", 1));
        Assert.True(parameters.Boolean("on"));
        Assert.Equal("kit.hedge", parameters.String("kit"));
        Assert.Equal(JsonValueKind.Array, parameters.Json("list").ValueKind);
        Assert.Equal("{}", parameters.Canonical);
        Assert.Throws<KeyNotFoundException>(() => parameters.Integer("missing"));
        Assert.Throws<InvalidOperationException>(() => parameters.String("count"));
    }

    [Fact]
    public void JsonValueTextHoldsCanonicalJson()
    {
        Assert.Equal("4", JsonValueText.Of(4).Text);
        Assert.Equal("true", JsonValueText.Of(true).Text);
        Assert.Equal("\"felt \\\"ä\\\"\"", JsonValueText.Of("felt \"ä\"").Text);
    }

    [Fact]
    public void Fixed16ArithmeticFollowsTheContract()
    {
        var two = Fixed16.FromInt(2);
        var half = new Fixed16(Fixed16.OneRaw / 2);

        Assert.Equal(131072, two.Raw);
        Assert.Equal(Fixed16.FromInt(1), two * half);
        Assert.Equal(Fixed16.FromInt(4), two / half);
        Assert.Equal(new Fixed16(163840), two + half);
        Assert.Equal(new Fixed16(98304), two - half);
    }

    [Fact]
    public void TheEmptyCriticalWorldHasRevisionZeroAndNothingToQuery()
    {
        var world = EmptyCriticalWorld.Instance;

        Assert.Equal(0u, world.Revision);
        Assert.Empty(world.Objects);
        Assert.False(world.TryGetHeight(1, 2, out _));
        Assert.False(world.TryGetLayoutCell(1, 2, out _));
    }

    [Fact]
    public void AddCriticalGeneratorRegistersASingleton()
    {
        using var provider = new ServiceCollection().AddCriticalGenerator<FlatGenerator>().BuildServiceProvider();

        var generator = Assert.Single(provider.GetServices<ICriticalGenerator>());
        Assert.Same(generator, provider.GetServices<ICriticalGenerator>().Single());
        Assert.Equal("flat", generator.Name);
    }

    private sealed class FlatGenerator : ICriticalGenerator
    {
        public string Name => "flat";

        public int Version => 1;

        public string Doc => "A test Generator.";

        public int DataTag => 202;

        public IReadOnlyList<CriticalParamSpec> Params { get; } = [new("spawns", CriticalParamKind.Integer, "Spawn points.", JsonValueText.Of(4), 0, 16)];

        public CriticalPayload Generate(CriticalGenerationContext context) => CriticalPayload.From(new PlacementData());
    }
}
