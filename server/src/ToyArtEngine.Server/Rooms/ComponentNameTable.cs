using System.Text.RegularExpressions;
using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// A Room's Component name table (M09 contract §9.6): ids from 1 in order of first declaration by
/// <c>CreateRoom</c>, <c>JoinRoom</c> or <c>QuickJoin</c>, at most <see cref="MaxEntries"/> names
/// matching <c>^[a-z][A-Za-z0-9]{0,63}$</c>. Entries are never removed while the Room is open, so a
/// connection only needs the entries beyond the count it was sent.
/// </summary>
internal sealed partial class ComponentNameTable
{
    /// <summary>The most names one Room keeps (the protocol's id range 1..4096).</summary>
    public const int MaxEntries = 4096;

    private readonly List<string> _names = [];
    private readonly Dictionary<string, int> _ids = new(StringComparer.Ordinal);

    /// <summary>The number of entries.</summary>
    public int Count => _names.Count;

    /// <summary>True when <paramref name="componentId"/> names an entry.</summary>
    /// <param name="componentId">A Component id.</param>
    /// <returns>Whether the id is in the table.</returns>
    public bool Contains(int componentId) => componentId >= 1 && componentId <= _names.Count;

    /// <summary>The id of <paramref name="name"/>, or null.</summary>
    /// <param name="name">A Component name.</param>
    /// <returns>The id, or null when the name is not in the table.</returns>
    public int? IdOf(string name) => _ids.TryGetValue(name, out var id) ? id : null;

    /// <summary>Adds the names not in the table yet, in order, at most <paramref name="maxNew"/> of them.</summary>
    /// <param name="names">Declared names.</param>
    /// <param name="rejected">Names that break the name rule or no longer fit; each is reported once per call.</param>
    /// <param name="maxNew">The most new entries this call may add (names already in the table cost nothing).</param>
    /// <returns>How many entries were added.</returns>
    public int Declare(IEnumerable<string> names, List<string> rejected, int maxNew = MaxEntries)
    {
        ArgumentNullException.ThrowIfNull(names);
        ArgumentNullException.ThrowIfNull(rejected);
        var added = 0;
        foreach (var name in names)
        {
            if (_ids.ContainsKey(name))
            {
                continue;
            }

            if (!NamePattern().IsMatch(name) || _names.Count >= MaxEntries || added >= maxNew)
            {
                rejected.Add(name);
                continue;
            }

            _names.Add(name);
            _ids[name] = _names.Count;
            added++;
        }

        return added;
    }

    /// <summary>The entries from index <paramref name="from"/> on (0 = the whole table), as wire values.</summary>
    /// <param name="from">The number of entries the receiver already has.</param>
    /// <returns>The new entries.</returns>
    public ComponentName[] EntriesFrom(int from)
    {
        if (from >= _names.Count)
        {
            return [];
        }

        var entries = new ComponentName[_names.Count - from];
        for (var index = from; index < _names.Count; index++)
        {
            entries[index - from] = new ComponentName { ComponentId = index + 1, Name = _names[index] };
        }

        return entries;
    }

    [GeneratedRegex("^[a-z][A-Za-z0-9]{0,63}$", RegexOptions.CultureInvariant)]
    private static partial Regex NamePattern();
}
