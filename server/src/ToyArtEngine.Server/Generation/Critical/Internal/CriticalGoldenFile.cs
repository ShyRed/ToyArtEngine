using System.Buffers;
using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>One entry of a golden file (M12 contract §9.1). An empty <see cref="Hash"/> marks a template that update mode fills in.</summary>
/// <param name="Generator">The Generator name.</param>
/// <param name="Version">The Generator Version.</param>
/// <param name="WorldSeed">The world seed.</param>
/// <param name="Chunk">The Chunk.</param>
/// <param name="StepId">The step id (the seed and the key in later entries' <c>Earlier</c>).</param>
/// <param name="Params">The step params object (partial; defaults fill the rest).</param>
/// <param name="Earlier">Indexes of the entries whose outputs feed this one.</param>
/// <param name="Hash">Lower-case hex SHA-256 of the payload, or "" for a template.</param>
/// <param name="Bytes">The payload size.</param>
internal sealed record CriticalGoldenEntry(
    string Generator, int Version, uint WorldSeed, ChunkKey Chunk, string StepId, JsonElement Params, IReadOnlyList<int> Earlier, string Hash, int Bytes)
{
    /// <summary>A short description for problem messages.</summary>
    /// <param name="index">The entry's index.</param>
    /// <returns>"entry 3 (seed 42, Chunk (0, 0))".</returns>
    public string Describe(int index) =>
        string.Create(CultureInfo.InvariantCulture, $"entry {index} (seed {WorldSeed}, Chunk ({Chunk.X}, {Chunk.Z}), step \"{StepId}\")");
}

/// <summary>Reads, writes and evaluates golden files (the internals of <see cref="CriticalGoldenSet"/>).</summary>
internal static class CriticalGoldenFile
{
    /// <summary>The description of a new file.</summary>
    public const string DefaultDescription =
        "Golden hashes of Critical Generator outputs (M12 contract section 9.1). Never edit a hash: bump the Generator Version and run the tests with TOYART_UPDATE_GOLDEN=1.";

    /// <summary>The seeds of the default entries of a Generator without templates.</summary>
    public static readonly uint[] DefaultSeeds = [0, 1, 42, uint.MaxValue];

    /// <summary>The Chunks of the default entries of a Generator without templates.</summary>
    public static readonly ChunkKey[] DefaultChunks = [new(0, 0), new(-1, 3), new(33_554_431, -33_554_431)];

    /// <summary>Parses a golden file's text.</summary>
    /// <param name="text">The JSON text.</param>
    /// <returns>The description and the entries.</returns>
    /// <exception cref="InvalidDataException">The text is not a golden file.</exception>
    public static (string Description, List<CriticalGoldenEntry> Entries) Parse(string text)
    {
        try
        {
            using var document = JsonDocument.Parse(text);
            var root = document.RootElement;
            var description = root.TryGetProperty("description", out var value) ? value.GetString() ?? "" : DefaultDescription;
            var entries = new List<CriticalGoldenEntry>();
            foreach (var entry in root.GetProperty("entries").EnumerateArray())
            {
                var chunk = entry.GetProperty("chunk");
                entries.Add(new CriticalGoldenEntry(
                    entry.GetProperty("generator").GetString() ?? "",
                    entry.GetProperty("version").GetInt32(),
                    entry.GetProperty("worldSeed").GetUInt32(),
                    new ChunkKey(chunk.GetProperty("x").GetInt32(), chunk.GetProperty("z").GetInt32()),
                    entry.GetProperty("stepId").GetString() ?? "",
                    entry.TryGetProperty("params", out var parameters) ? parameters.Clone() : CanonicalJsonText.Parse("{}"),
                    entry.TryGetProperty("earlier", out var earlier) ? [.. earlier.EnumerateArray().Select(index => index.GetInt32())] : [],
                    entry.TryGetProperty("hash", out var hash) ? hash.GetString() ?? "" : "",
                    entry.TryGetProperty("bytes", out var bytes) ? bytes.GetInt32() : 0));
            }

            return (description, entries);
        }
        catch (Exception exception) when (exception is JsonException or InvalidOperationException or KeyNotFoundException or FormatException)
        {
            throw new InvalidDataException($"Not a golden file ({{ \"description\", \"entries\": [...] }}): {exception.Message}", exception);
        }
    }

    /// <summary>The file text: indented JSON, LF line endings, a final newline.</summary>
    /// <param name="description">The description.</param>
    /// <param name="entries">The entries.</param>
    /// <returns>The text.</returns>
    public static string Format(string description, IReadOnlyList<CriticalGoldenEntry> entries)
    {
        var buffer = new ArrayBufferWriter<byte>();
        var options = new JsonWriterOptions { Indented = true, NewLine = "\n", Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
        using (var writer = new Utf8JsonWriter(buffer, options))
        {
            writer.WriteStartObject();
            writer.WriteString("description", description);
            writer.WriteStartArray("entries");
            foreach (var entry in entries)
            {
                writer.WriteStartObject();
                writer.WriteString("generator", entry.Generator);
                writer.WriteNumber("version", entry.Version);
                writer.WriteNumber("worldSeed", entry.WorldSeed);
                writer.WriteStartObject("chunk");
                writer.WriteNumber("x", entry.Chunk.X);
                writer.WriteNumber("z", entry.Chunk.Z);
                writer.WriteEndObject();
                writer.WriteString("stepId", entry.StepId);
                writer.WritePropertyName("params");
                CanonicalJsonText.Write(writer, entry.Params);
                writer.WriteStartArray("earlier");
                foreach (var index in entry.Earlier)
                {
                    writer.WriteNumberValue(index);
                }

                writer.WriteEndArray();
                writer.WriteString("hash", entry.Hash);
                writer.WriteNumber("bytes", entry.Bytes);
                writer.WriteEndObject();
            }

            writer.WriteEndArray();
            writer.WriteEndObject();
        }

        return Encoding.UTF8.GetString(buffer.WrittenSpan) + "\n";
    }

    /// <summary>
    /// Generates every entry's payload (earlier entries first, each once) and returns, per index,
    /// the payload or the reason it could not be generated.
    /// </summary>
    /// <param name="entries">The entries.</param>
    /// <param name="generators">The Generators by name.</param>
    /// <returns>Per entry: the payload, or null and a problem.</returns>
    public static (CriticalPayload? Payload, string? Problem)[] Evaluate(IReadOnlyList<CriticalGoldenEntry> entries, IReadOnlyDictionary<string, ICriticalGenerator> generators)
    {
        var results = new (CriticalPayload?, string?)[entries.Count];
        var state = new int[entries.Count]; // 0 pending, 1 running, 2 done
        for (var index = 0; index < entries.Count; index++)
        {
            Evaluate(entries, generators, index, results, state);
        }

        return results;
    }

    private static (CriticalPayload? Payload, string? Problem) Evaluate(
        IReadOnlyList<CriticalGoldenEntry> entries,
        IReadOnlyDictionary<string, ICriticalGenerator> generators,
        int index,
        (CriticalPayload?, string?)[] results,
        int[] state)
    {
        if (state[index] == 2)
        {
            return results[index];
        }

        if (state[index] == 1)
        {
            return (null, $"{entries[index].Describe(index)} is part of an earlier-entry cycle");
        }

        state[index] = 1;
        results[index] = Generate(entries, generators, index, results, state);
        state[index] = 2;
        return results[index];
    }

    private static (CriticalPayload?, string?) Generate(
        IReadOnlyList<CriticalGoldenEntry> entries,
        IReadOnlyDictionary<string, ICriticalGenerator> generators,
        int index,
        (CriticalPayload?, string?)[] results,
        int[] state)
    {
        var entry = entries[index];
        var name = $"{entry.Generator}@{entry.Version}";
        if (!generators.TryGetValue(entry.Generator, out var generator) || generator.Version != entry.Version)
        {
            return (null, $"{entry.Describe(index)} of `{name}`: that Generator version is not registered");
        }

        var earlier = new Dictionary<string, CriticalPayload>(StringComparer.Ordinal);
        foreach (var source in entry.Earlier)
        {
            if (source < 0 || source >= entries.Count || source == index)
            {
                return (null, string.Create(CultureInfo.InvariantCulture, $"{entry.Describe(index)} of `{name}`: earlier index {source} names no other entry"));
            }

            var (payload, problem) = Evaluate(entries, generators, source, results, state);
            if (payload is null)
            {
                return (null, $"{entry.Describe(index)} of `{name}` needs an earlier entry that failed: {problem}");
            }

            earlier[entries[source].StepId] = payload;
        }

        var seed = SeedHierarchy.StepSeed(SeedHierarchy.ChunkSeed(entry.WorldSeed, entry.Chunk.X, entry.Chunk.Z), entry.StepId);
        var problems = new List<string>();
        var parameters = CriticalParamResolver.Resolve(generator, entry.StepId, seed, entry.Params, new Dictionary<string, string>(), problems);
        if (parameters is null)
        {
            return (null, $"{entry.Describe(index)} of `{name}`: {string.Join("; ", problems)}");
        }

        try
        {
            var context = new CriticalGenerationContext(entry.Chunk, entry.WorldSeed, seed, entry.StepId, parameters, earlier, CancellationToken.None);
            return (generator.Generate(context), null);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            return (null, $"{entry.Describe(index)} of `{name}` threw {exception.GetType().Name}: {exception.Message}");
        }
    }
}
