using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>One golden entry (M12 contract §9.1): a Generator run and the SHA-256 of its payload.</summary>
/// <param name="Generator">The Generator name.</param>
/// <param name="Version">Its Generator Version.</param>
/// <param name="WorldSeed">The world seed.</param>
/// <param name="Chunk">The Chunk.</param>
/// <param name="StepId">The step id.</param>
/// <param name="ParamsJson">The params given over the defaults, as a JSON object.</param>
/// <param name="Earlier">Indices of entries whose outputs feed this one.</param>
/// <param name="Hash">Lower-case hex SHA-256 of the payload bytes.</param>
/// <param name="Bytes">The payload size.</param>
internal sealed record GoldenEntry(
    string Generator, int Version, uint WorldSeed, ChunkKey Chunk, string StepId, string ParamsJson, int[] Earlier, string Hash, int Bytes)
{
    /// <summary>True when both entries describe the same run (hash and size aside).</summary>
    public bool SameRun(GoldenEntry other) =>
        Generator == other.Generator && Version == other.Version && WorldSeed == other.WorldSeed && Chunk == other.Chunk
        && StepId == other.StepId && JsonNode.DeepEquals(JsonNode.Parse(ParamsJson), JsonNode.Parse(other.ParamsJson));
}

/// <summary>
/// Reads, computes and writes <c>critical-golden.json</c>. Test-side stand-in for the public
/// <c>CriticalGoldenSet</c> while that is a stub (stream B; the integrator may switch to it).
/// </summary>
internal static class CriticalGoldenFile
{
    /// <summary>The golden file in the repository.</summary>
    public static string Path => TestServer.RepoPaths.Combine("server/tests/ToyArtEngine.Server.Tests/Generation/Golden/critical-golden.json");

    /// <summary>The <c>description</c> written into the file.</summary>
    public const string Description =
        "Golden hashes of the built-in Critical Generators (M12 contract §9.1, QA-05): SHA-256 of the payload per generator, version, world seed, Chunk, step and params. "
        + "Never edit by hand; a changed hash means the Generator Version must be bumped. New versions: TOYART_UPDATE_GOLDEN=1 dotnet test.";

    /// <summary>The entries of the file, or none when it does not exist.</summary>
    public static List<GoldenEntry> Load()
    {
        if (!File.Exists(Path))
        {
            return [];
        }

        using var document = JsonDocument.Parse(File.ReadAllBytes(Path));
        return [.. document.RootElement.GetProperty("entries").EnumerateArray().Select(entry => new GoldenEntry(
            entry.GetProperty("generator").GetString()!,
            entry.GetProperty("version").GetInt32(),
            entry.GetProperty("worldSeed").GetUInt32(),
            new ChunkKey(entry.GetProperty("chunk").GetProperty("x").GetInt32(), entry.GetProperty("chunk").GetProperty("z").GetInt32()),
            entry.GetProperty("stepId").GetString()!,
            entry.GetProperty("params").GetRawText(),
            [.. entry.GetProperty("earlier").EnumerateArray().Select(index => index.GetInt32())],
            entry.GetProperty("hash").GetString()!,
            entry.GetProperty("bytes").GetInt32()))];
    }

    /// <summary>Writes the file (LF, two-space indent, trailing newline).</summary>
    public static void Save(IReadOnlyList<GoldenEntry> entries)
    {
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream, new JsonWriterOptions { Indented = true, NewLine = "\n", Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }))
        {
            writer.WriteStartObject();
            writer.WriteString("description", Description);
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
                using (var parameters = JsonDocument.Parse(entry.ParamsJson))
                {
                    parameters.RootElement.WriteTo(writer);
                }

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

        Directory.CreateDirectory(System.IO.Path.GetDirectoryName(Path)!);
        File.WriteAllText(Path, Encoding.UTF8.GetString(stream.ToArray()) + "\n", new UTF8Encoding(false));
    }

    /// <summary>Generates the payload of entry <paramref name="index"/>, its earlier entries first (memoized).</summary>
    public static CriticalPayload Compute(
        IReadOnlyList<GoldenEntry> entries, int index, IReadOnlyDictionary<string, ICriticalGenerator> generators, Dictionary<int, CriticalPayload> memo)
    {
        if (memo.TryGetValue(index, out var known))
        {
            return known;
        }

        var entry = entries[index];
        var earlier = new Dictionary<string, CriticalPayload>(StringComparer.Ordinal);
        foreach (var input in entry.Earlier)
        {
            if (input >= index)
            {
                throw new InvalidOperationException(string.Create(CultureInfo.InvariantCulture, $"entry {index} reads entry {input}, which is not earlier in the file"));
            }

            earlier[entries[input].StepId] = Compute(entries, input, generators, memo);
        }

        var payload = CriticalHarness.Run(generators[entry.Generator], entry.WorldSeed, entry.Chunk, entry.StepId, entry.ParamsJson, earlier);
        memo[index] = payload;
        return payload;
    }

    /// <summary>
    /// Every problem of the file against the Generators: a changed hash or size, a registered
    /// version with fewer than <paramref name="minimumEntries"/> entries, entries of an unregistered version.
    /// </summary>
    public static List<string> Verify(IReadOnlyList<GoldenEntry> entries, IReadOnlyList<ICriticalGenerator> generators, int minimumEntries)
    {
        var problems = new List<string>();
        var byName = generators.ToDictionary(generator => generator.Name, StringComparer.Ordinal);
        var memo = new Dictionary<int, CriticalPayload>();
        for (var index = 0; index < entries.Count; index++)
        {
            var entry = entries[index];
            if (!byName.TryGetValue(entry.Generator, out var generator) || generator.Version != entry.Version)
            {
                problems.Add(string.Create(CultureInfo.InvariantCulture, $"entry {index}: {entry.Generator}@{entry.Version} is not registered; run with TOYART_UPDATE_GOLDEN=1 to remove its entries"));
                continue;
            }

            var payload = Compute(entries, index, byName, memo);
            if (payload.Hash != entry.Hash || payload.Bytes.Length != entry.Bytes)
            {
                problems.Add(string.Create(CultureInfo.InvariantCulture, $"entry {index}: output of {entry.Generator}@{entry.Version} changed: bump its Generator Version and run with TOYART_UPDATE_GOLDEN=1"));
            }
        }

        foreach (var generator in generators)
        {
            var count = entries.Count(entry => entry.Generator == generator.Name && entry.Version == generator.Version);
            if (count < minimumEntries)
            {
                problems.Add(string.Create(CultureInfo.InvariantCulture, $"{generator.Name}@{generator.Version} has {count} golden entries, at least {minimumEntries} are needed; run with TOYART_UPDATE_GOLDEN=1"));
            }
        }

        return problems;
    }
}
