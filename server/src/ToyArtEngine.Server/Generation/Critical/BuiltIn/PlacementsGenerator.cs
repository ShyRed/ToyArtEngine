using System.Buffers.Binary;
using System.Globalization;
using System.Text.Json;
using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// <c>placements@1</c> (PROC-24, PROC-30, M12 contract §8.3): spawn points and gameplay objects
/// (trees, rocks, resources, chests) with proxies, kept apart, clear of walls, standing on an
/// earlier terrain step's heights.
/// </summary>
internal sealed class PlacementsGenerator : ICriticalGenerator
{
    /// <summary>The <c>type</c> of spawn points.</summary>
    public const string SpawnPointType = "spawnPoint";

    private const string Id = "placements@1";
    private const int MaxKinds = 16;
    private const int MaxObjects = 1024;
    private const int SpawnSpacingMm = 2000;

    /// <inheritdoc/>
    public string Name => "placements";

    /// <inheritdoc/>
    public int Version => 1;

    /// <inheritdoc/>
    public string Doc => "Spawn points and gameplay objects with collision proxies, on terrain and inside a layout's rules.";

    /// <inheritdoc/>
    public int DataTag => 202;

    /// <inheritdoc/>
    public IReadOnlyList<CriticalParamSpec> Params { get; } =
    [
        new("ground", CriticalParamKind.String, "An earlier terrain step: objects stand on its heights.", JsonValueText.Of("")),
        new("layout", CriticalParamKind.String, "An earlier layout step: where rules and walls apply.", JsonValueText.Of("")),
        new("spawns", CriticalParamKind.Integer, "Spawn points, in the layout's rooms (start room first) or anywhere.", JsonValueText.Of(4), 0, 16),
        new("objects", CriticalParamKind.Json, "Object kinds: type, recipe, count, proxy, spacing, where, loot.", new JsonValueText("[]")),
        new("margin", CriticalParamKind.Number, "Distance kept from the Chunk edge.", JsonValueText.Of(1), 0, 32, "m"),
    ];

    /// <inheritdoc/>
    public CriticalPayload Generate(CriticalGenerationContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        var p = context.Params;
        var ground = BuiltInInputs.Earlier<TerrainData>(context, Id, "ground", "a terrain step");
        var layout = BuiltInInputs.Earlier<LayoutData>(context, Id, "layout", "a layout step");
        var spawns = p.Integer("spawns");
        var kinds = ParseKinds(context, p.Json("objects"), spawns, layout is not null);

        var placer = new PlacementPlacer(context, layout, ground is null ? null : HeightsMm(ground), ground?.Samples ?? 0, p.Scaled("margin", 1000));
        if (spawns > 0)
        {
            var spawnKind = new PlacementKind(
                SpawnPointType, "", spawns, spawns, new ProxyShape { Kind = ProxyKind.None }, SpawnSpacingMm,
                layout is null ? PlacementWhere.Anywhere : PlacementWhere.Rooms, "");
            placer.Place(spawnKind, spawns, layout is null ? PlacementWhere.Anywhere : PlacementWhere.StartRoom);
        }

        for (var index = 0; index < kinds.Count; index++)
        {
            var kind = kinds[index];
            var count = kind.CountMin == kind.CountMax
                ? kind.CountMin
                : new SeededRandom(SeedHierarchy.ParamSeed(context.Seed, index.ToString(CultureInfo.InvariantCulture))).Int(kind.CountMin, kind.CountMax);
            placer.Place(kind, count, kind.Where);
        }

        return CriticalPayload.From(new PlacementData { Objects = [.. placer.Objects] });
    }

    /// <summary>Every object kind, or TAE8944 listing every problem.</summary>
    private static List<PlacementKind> ParseKinds(CriticalGenerationContext context, JsonElement objects, int spawns, bool hasLayout)
    {
        var problems = new List<string>();
        var kinds = new List<PlacementKind>();
        if (objects.ValueKind != JsonValueKind.Array)
        {
            throw BuiltInInputs.Invalid(context, Id, ["objects must be a list of object kinds"]);
        }

        if (objects.GetArrayLength() > MaxKinds)
        {
            problems.Add(string.Create(CultureInfo.InvariantCulture, $"objects has {objects.GetArrayLength()} kinds, at most {MaxKinds} are allowed"));
        }

        var index = 0;
        long total = spawns;
        foreach (var element in objects.EnumerateArray())
        {
            var kind = PlacementKind.Parse(element, index++, hasLayout, problems);
            if (kind is not null)
            {
                kinds.Add(kind);
                total += kind.CountMax;
            }
        }

        if (total > MaxObjects)
        {
            problems.Add(string.Create(CultureInfo.InvariantCulture, $"up to {total} objects in total, at most {MaxObjects} are allowed"));
        }

        return problems.Count == 0 ? kinds : throw BuiltInInputs.Invalid(context, Id, problems);
    }

    /// <summary>The decoded heights of a terrain output in millimetres.</summary>
    /// <param name="terrain">The terrain output.</param>
    /// <returns>samples² heights.</returns>
    internal static int[] HeightsMm(TerrainData terrain)
    {
        var heights = new int[terrain.Samples * terrain.Samples];
        for (var i = 0; i < heights.Length; i++)
        {
            heights[i] = terrain.BaseMm + (BinaryPrimitives.ReadUInt16LittleEndian(terrain.Heights.AsSpan(i * 2)) * terrain.StepMm);
        }

        return heights;
    }
}
