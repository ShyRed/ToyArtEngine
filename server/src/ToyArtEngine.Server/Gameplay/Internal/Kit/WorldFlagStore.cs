namespace ToyArtEngine.Server.Gameplay.Internal.Kit;

/// <summary>
/// The world-scope Flags of a Room's Game World (M16 contract §18.4): loaded with the Game World,
/// written with its Edit Layer flush (<c>world_flags</c>, migration 0006) or kept for the Room's life
/// without persistence. Room thread only.
/// </summary>
/// <param name="checkThread">Throws off the Room thread (TAE8923, Development).</param>
internal sealed class WorldFlagStore(Action checkThread) : FlagStore(checkThread)
{
    private readonly Dictionary<string, int> _values = new(StringComparer.Ordinal);
    private readonly SortedSet<string> _unsaved = new(StringComparer.Ordinal);

    /// <summary>The Game World id the values belong to ("" without persistence).</summary>
    public string WorldId { get; private set; } = "";

    /// <summary>Replaces every value with the loaded ones of <paramref name="worldId"/>; nothing is changed or unsaved after it.</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="values">The stored values, or null for none.</param>
    public void Load(string worldId, IReadOnlyDictionary<string, int>? values)
    {
        WorldId = worldId;
        _values.Clear();
        _unsaved.Clear();
        ClearChanged();
        foreach (var (name, value) in values ?? new Dictionary<string, int>())
        {
            if (IsValidName(name) && _values.Count < MaxFlags)
            {
                _values[name] = value;
            }
        }
    }

    /// <summary>The values changed since the last call, for a persistence batch; clears them.</summary>
    /// <returns>The values by name.</returns>
    public IReadOnlyDictionary<string, int> TakeUnsaved()
    {
        var taken = new SortedDictionary<string, int>(StringComparer.Ordinal);
        foreach (var name in _unsaved)
        {
            taken[name] = _values.GetValueOrDefault(name);
        }

        _unsaved.Clear();
        return taken;
    }

    /// <summary>Marks the names of a failed batch unsaved again.</summary>
    /// <param name="names">The names.</param>
    public void ReturnUnsaved(IEnumerable<string> names)
    {
        ArgumentNullException.ThrowIfNull(names);
        foreach (var name in names)
        {
            _unsaved.Add(name);
        }
    }

    /// <inheritdoc/>
    public override IReadOnlyDictionary<string, int> Snapshot() => new SortedDictionary<string, int>(_values, StringComparer.Ordinal);

    /// <inheritdoc/>
    protected override int Count => _values.Count;

    /// <inheritdoc/>
    protected override bool TryRead(string name, out int value) => _values.TryGetValue(name, out value);

    /// <inheritdoc/>
    protected override void Write(string name, int value) => _values[name] = value;

    /// <inheritdoc/>
    protected override void OnChanged(string name) => _unsaved.Add(name);
}
