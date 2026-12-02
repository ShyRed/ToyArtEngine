using System.Globalization;
using ToyArtEngine.Server.Generation.Critical.Internal;

namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>
/// Golden hashes of Critical Generator outputs (M12 contract §9.1, QA-05): SHA-256 of the payload
/// per Generator, version, world seed, Chunk, step and params. Public so Games can check their own
/// Generators in their tests.
/// </summary>
/// <remarks>
/// An entry with an empty <c>hash</c> is a template: write the seeds, Chunks, params and
/// <c>earlier</c> indexes you want covered and let <see cref="Update"/> fill in the hash. A
/// Generator version without entries gets copies of the newest older version's entries, or, when
/// there are none, 12 default entries (seeds 0, 1, 42 and 4294967295 on the Chunks (0, 0), (−1, 3)
/// and (33554431, −33554431), default params, no earlier outputs).
/// </remarks>
public sealed class CriticalGoldenSet
{
    private readonly string _description;
    private List<CriticalGoldenEntry> _entries;

    private CriticalGoldenSet(string description, List<CriticalGoldenEntry> entries)
    {
        _description = description;
        _entries = entries;
    }

    /// <summary>The number of entries.</summary>
    public int Count => _entries.Count;

    /// <summary>Reads a golden file (<c>{ "description", "entries": [...] }</c>); a missing file is an empty set.</summary>
    /// <param name="path">The file path.</param>
    /// <returns>The set.</returns>
    /// <exception cref="InvalidDataException">The file is not a golden file.</exception>
    public static CriticalGoldenSet Load(string path)
    {
        ArgumentNullException.ThrowIfNull(path);
        if (!File.Exists(path))
        {
            return new CriticalGoldenSet(CriticalGoldenFile.DefaultDescription, []);
        }

        var (description, entries) = CriticalGoldenFile.Parse(File.ReadAllText(path));
        return new CriticalGoldenSet(description, entries);
    }

    /// <summary>
    /// Regenerates every entry with the given Generators and lists the problems: a hash mismatch,
    /// a registered version without entries, entries of a version that is not registered.
    /// </summary>
    /// <param name="generators">The registered Generators.</param>
    /// <returns>Every problem; empty when the outputs match.</returns>
    public IReadOnlyList<string> Verify(IEnumerable<ICriticalGenerator> generators)
    {
        var registered = ByName(generators);
        var problems = new List<string>();
        foreach (var generator in registered.Values.OrderBy(generator => generator.Name, StringComparer.Ordinal))
        {
            if (!_entries.Exists(entry => entry.Generator == generator.Name && entry.Version == generator.Version))
            {
                problems.Add(Format($"`{generator.Name}@{generator.Version}` has no golden entries: run the tests with TOYART_UPDATE_GOLDEN=1"));
            }
        }

        var results = CriticalGoldenFile.Evaluate(_entries, registered);
        for (var index = 0; index < _entries.Count; index++)
        {
            var entry = _entries[index];
            var name = Format($"{entry.Generator}@{entry.Version}");
            var (payload, problem) = results[index];
            if (!IsRegistered(registered, entry))
            {
                problems.Add($"{entry.Describe(index)}: `{name}` is no longer registered: run the tests with TOYART_UPDATE_GOLDEN=1 to remove its entries");
            }
            else if (payload is null)
            {
                problems.Add(problem ?? entry.Describe(index));
            }
            else if (entry.Hash.Length == 0)
            {
                problems.Add($"{entry.Describe(index)} of `{name}` has no hash yet: run the tests with TOYART_UPDATE_GOLDEN=1");
            }
            else if (payload.Hash != entry.Hash)
            {
                problems.Add($"output of `{name}` changed ({entry.Describe(index)}): bump its Generator Version and run with TOYART_UPDATE_GOLDEN=1");
            }
        }

        return problems;
    }

    /// <summary>
    /// Update mode (<c>TOYART_UPDATE_GOLDEN=1</c>): adds entries for versions without entries, removes
    /// entries of unregistered versions and writes the file; refuses to change an existing entry's hash.
    /// </summary>
    /// <param name="generators">The registered Generators.</param>
    /// <param name="path">The file to write.</param>
    /// <returns>The refusals (changed hashes of existing entries); empty when the file was written.</returns>
    public IReadOnlyList<string> Update(IEnumerable<ICriticalGenerator> generators, string path)
    {
        ArgumentNullException.ThrowIfNull(path);
        var registered = ByName(generators);
        var refusals = new List<string>();
        var (entries, replacements) = WithNewVersions(registered);
        var kept = KeepRegistered(entries, replacements, registered, refusals);
        var results = CriticalGoldenFile.Evaluate(kept, registered);
        var updated = new List<CriticalGoldenEntry>(kept.Count);
        for (var index = 0; index < kept.Count; index++)
        {
            var entry = kept[index];
            var (payload, problem) = results[index];
            if (payload is null)
            {
                refusals.Add(problem ?? entry.Describe(index));
            }
            else if (entry.Hash.Length > 0 && entry.Hash != payload.Hash)
            {
                refusals.Add($"refusing to change the hash of {entry.Describe(index)} of `{entry.Generator}@{entry.Version}`: its output changed, so bump its Generator Version");
            }
            else
            {
                updated.Add(entry with { Hash = payload.Hash, Bytes = payload.Bytes.Length });
            }
        }

        if (refusals.Count > 0)
        {
            return refusals;
        }

        var directory = Path.GetDirectoryName(Path.GetFullPath(path));
        if (directory is not null)
        {
            Directory.CreateDirectory(directory);
        }

        File.WriteAllText(path, CriticalGoldenFile.Format(_description, updated));
        _entries = updated;
        return [];
    }

    /// <summary>The entries plus copies (templates) for every registered version without entries; maps a copied entry's index to its copy's.</summary>
    private (List<CriticalGoldenEntry> Entries, Dictionary<int, int> Replacements) WithNewVersions(Dictionary<string, ICriticalGenerator> registered)
    {
        var entries = new List<CriticalGoldenEntry>(_entries);
        var replacements = new Dictionary<int, int>();
        foreach (var generator in registered.Values.OrderBy(generator => generator.Name, StringComparer.Ordinal))
        {
            if (_entries.Exists(entry => entry.Generator == generator.Name && entry.Version == generator.Version))
            {
                continue;
            }

            var older = _entries.Where(entry => entry.Generator == generator.Name && entry.Version < generator.Version).Select(entry => entry.Version).DefaultIfEmpty(0).Max();
            if (older > 0)
            {
                for (var index = 0; index < _entries.Count; index++)
                {
                    if (_entries[index].Generator == generator.Name && _entries[index].Version == older)
                    {
                        replacements[index] = entries.Count;
                        entries.Add(_entries[index] with { Version = generator.Version, Hash = "", Bytes = 0 });
                    }
                }

                continue;
            }

            foreach (var chunk in CriticalGoldenFile.DefaultChunks)
            {
                foreach (var seed in CriticalGoldenFile.DefaultSeeds)
                {
                    entries.Add(new CriticalGoldenEntry(generator.Name, generator.Version, seed, chunk, generator.Name, CanonicalJsonText.Parse("{}"), [], "", 0));
                }
            }
        }

        return (entries, replacements);
    }

    /// <summary>Drops entries of unregistered versions and renumbers <c>earlier</c> (a dropped source becomes its copy).</summary>
    private static List<CriticalGoldenEntry> KeepRegistered(
        List<CriticalGoldenEntry> entries, Dictionary<int, int> replacements, Dictionary<string, ICriticalGenerator> registered, List<string> refusals)
    {
        var newIndex = new Dictionary<int, int>();
        for (var index = 0; index < entries.Count; index++)
        {
            if (IsRegistered(registered, entries[index]))
            {
                newIndex[index] = newIndex.Count;
            }
        }

        var kept = new List<CriticalGoldenEntry>(newIndex.Count);
        foreach (var (index, _) in newIndex.OrderBy(pair => pair.Value))
        {
            var entry = entries[index];
            var earlier = new List<int>(entry.Earlier.Count);
            foreach (var source in entry.Earlier)
            {
                var target = newIndex.ContainsKey(source) ? source : replacements.GetValueOrDefault(source, -1);
                if (target < 0 || !newIndex.TryGetValue(target, out var renumbered))
                {
                    refusals.Add(Format($"{entry.Describe(index)} uses earlier entry {source}, which is removed and has no copy for a registered version"));
                    renumbered = -1;
                }

                earlier.Add(renumbered);
            }

            kept.Add(entry with { Earlier = earlier });
        }

        return kept;
    }

    private static bool IsRegistered(Dictionary<string, ICriticalGenerator> registered, CriticalGoldenEntry entry) =>
        registered.TryGetValue(entry.Generator, out var generator) && generator.Version == entry.Version;

    private static Dictionary<string, ICriticalGenerator> ByName(IEnumerable<ICriticalGenerator> generators)
    {
        ArgumentNullException.ThrowIfNull(generators);
        var byName = new Dictionary<string, ICriticalGenerator>(StringComparer.Ordinal);
        foreach (var generator in generators)
        {
            byName.TryAdd(generator.Name, generator);
        }

        return byName;
    }

    private static string Format(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);
}
