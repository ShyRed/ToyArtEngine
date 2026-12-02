using System.Diagnostics.CodeAnalysis;
using MessagePack;
using Microsoft.Extensions.Logging.Abstractions;
using ToyArtEngine.Server.Content;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Storage;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>A test Critical Data type (tag <see cref="CriticalTestKit.FakeTag"/>): a number and a text.</summary>
internal sealed class FakeData
{
    public long Value { get; init; }

    public string Text { get; init; } = "";

    /// <summary>The descriptor the kit registers.</summary>
    public static CriticalDataDescriptor<FakeData> Descriptor { get; } = new(
        CriticalTestKit.FakeTag,
        "FakeData",
        new PayloadCodec<FakeData>(Read, Write));

    private static FakeData Read(ref MessagePackReader reader)
    {
        var count = reader.ReadArrayHeader();
        if (count != 2)
        {
            throw new InvalidDataException("FakeData is a pair");
        }

        var value = reader.ReadInt64();
        var text = reader.ReadString() ?? "";
        return new FakeData { Value = value, Text = text };
    }

    private static void Write(ref MessagePackWriter writer, FakeData data)
    {
        writer.WriteArrayHeader(2);
        writer.Write(data.Value);
        writer.Write(data.Text);
    }
}

/// <summary>
/// A configurable fake Critical Generator that counts its calls. By default it returns a
/// <see cref="FakeData"/> whose value derives from the seed, the Chunk and the "size" param, and
/// whose text lists the earlier outputs it saw.
/// </summary>
internal class FakeGenerator(string name, int version = 1) : ICriticalGenerator
{
    private int _calls;

    public string Name { get; } = name;

    public int Version { get; } = version;

    public string Doc => $"A fake Generator named {Name}.";

    public virtual int DataTag => CriticalTestKit.FakeTag;

    public virtual IReadOnlyList<CriticalParamSpec> Params { get; } =
    [
        new("size", CriticalParamKind.Integer, "Size.", JsonValueText.Of(4), Min: 1, Max: 100),
        new("height", CriticalParamKind.Number, "Height.", new JsonValueText("1.5"), Min: 0, Max: 10, Unit: "m"),
        new("mode", CriticalParamKind.Enum, "Mode.", JsonValueText.Of("flat"), Values: ["flat", "hilly"]),
    ];

    /// <summary>How often <see cref="Generate"/> ran.</summary>
    public int Calls => Volatile.Read(ref _calls);

    /// <summary>The last context <see cref="Generate"/> got.</summary>
    public CriticalGenerationContext? LastContext { get; private set; }

    /// <summary>Replaces the output (default: <see cref="DefaultOutput"/>).</summary>
    public Func<CriticalGenerationContext, CriticalPayload>? Body { get; set; }

    public CriticalPayload Generate(CriticalGenerationContext context)
    {
        Interlocked.Increment(ref _calls);
        LastContext = context;
        return Body is null ? DefaultOutput(context) : Body(context);
    }

    /// <summary>The default output: value from seed, Chunk and size; text of the earlier step ids and hashes.</summary>
    public static CriticalPayload DefaultOutput(CriticalGenerationContext context) => CriticalPayload.From(new FakeData
    {
        Value = context.Seed + (context.Chunk.X * 1000L) + context.Chunk.Z + context.Params.Integer("size"),
        Text = string.Join(",", context.Earlier.OrderBy(pair => pair.Key, StringComparer.Ordinal).Select(pair => pair.Key + "=" + pair.Value.Hash[..8])),
    });
}

/// <summary>Content documents in memory, by Asset ID (a revision per document).</summary>
internal sealed class MemoryContent : IContentSource
{
    private readonly Dictionary<string, ContentDocument> _documents = new(StringComparer.Ordinal);

    public int Reads { get; private set; }

    public void Set(string assetId, string text, string revision = "r1") => _documents[assetId] = new ContentDocument(text, revision);

    public bool TryRead(string assetId, [NotNullWhen(true)] out ContentDocument? document)
    {
        Reads++;
        return _documents.TryGetValue(assetId, out document);
    }
}

/// <summary>Builds Recipes, a migrated database and generation services for the critical tests.</summary>
internal static class CriticalTestKit
{
    /// <summary>The tag of <see cref="FakeData"/>.</summary>
    public const int FakeTag = 10950;

    static CriticalTestKit() => CriticalDataFormats.Register(FakeData.Descriptor);

    /// <summary>Registers the fake type (idempotent; call before encoding a <see cref="FakeData"/>).</summary>
    public static void EnsureRegistered() => CriticalDataFormats.Register(FakeData.Descriptor);

    /// <summary>A Recipe document with the given steps (JSON objects); <c>side</c> defaults to critical.</summary>
    public static string Recipe(string name, params string[] steps) => $$"""
        {
          "type": "recipe",
          "formatVersion": 1,
          "name": "{{name}}",
          "doc": "A test Recipe.",
          "tags": [],
          "generator": null,
          "generatorVersion": null,
          "extends": null,
          "seed": 7,
          "params": {},
          "steps": [{{string.Join(",", steps)}}]
        }
        """;

    /// <summary>A critical step object.</summary>
    public static string Step(string id, string generator, int version = 1, string parameters = "{}", string side = "critical") =>
        $$"""{ "id": "{{id}}", "side": "{{side}}", "generator": "{{generator}}", "generatorVersion": {{version}}, "params": {{parameters}} }""";

    /// <summary>Generation options for tests: one worker unless told, a short timeout.</summary>
    public static GenerationOptions Options(int workers = 2, bool cache = true, int timeoutMs = 2000, int maxPayloadBytes = GenerationOptions.MaxPayloadLimit) => new()
    {
        Workers = workers,
        Cache = cache,
        StepTimeout = TimeSpan.FromMilliseconds(timeoutMs),
        MaxPayloadBytes = maxPayloadBytes,
    };

    /// <summary>A generation service over a migrated temp database.</summary>
    public static CriticalGenerationService Service(
        TempDatabase database,
        MemoryContent content,
        IEnumerable<ICriticalGenerator> generators,
        GenerationOptions? options = null,
        IEnumerable<ICriticalOutputValidator>? validators = null)
    {
        EnsureRegistered();
        return new CriticalGenerationService(
            new CriticalGeneratorRegistry(generators),
            new CriticalRecipeSource(content),
            new CriticalDataRepository(database.Database),
            validators ?? [],
            options ?? Options(),
            null,
            NullLogger.Instance,
            TimeProvider.System);
    }

    /// <summary>A migrated temp database.</summary>
    public static TempDatabase Database()
    {
        var database = new TempDatabase();
        database.Runner().Run();
        return database;
    }

    /// <summary>A request for Chunk (0, 0) of <paramref name="recipe"/>.</summary>
    public static CriticalChunkRequest Request(
        string recipe, uint worldSeed = 42, string worldId = "level.test", IReadOnlyDictionary<string, string>? overrides = null, CriticalPriority priority = CriticalPriority.Now) =>
        new(worldId, new ToyArtEngine.Server.World.ChunkKey(0, 0), recipe, worldSeed, overrides ?? new Dictionary<string, string>(), priority);
}
