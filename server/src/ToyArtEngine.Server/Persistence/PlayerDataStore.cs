using System.Diagnostics.CodeAnalysis;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.Persistence;

/// <summary>
/// A member's Game data saved with its Player save (<see cref="IPlayerData"/>, M10 contract §8.2,
/// §10.5): payload bytes by key, encoded with the codec the Game passes. Every change bumps
/// <see cref="Version"/>, which marks the Player save dirty. Room thread only.
/// </summary>
internal sealed class PlayerDataStore : IPlayerData
{
    /// <summary>The longest key (a <c>GameErrorParam</c>-sized name).</summary>
    public const int MaxKeyLength = 64;

    /// <summary>The most entries one Player keeps.</summary>
    public const int MaxEntries = 256;

    private readonly Dictionary<string, byte[]> _entries = new(StringComparer.Ordinal);

    /// <summary>Throws off the Room thread (TAE8923 in Development); set by the gameplay side, no check when null.</summary>
    public Action? ThreadCheck { get; set; }

    /// <summary>Bumped by every <see cref="Set{T}"/> and successful <see cref="Remove"/>.</summary>
    public int Version { get; private set; }

    /// <summary>Replaces every entry with the saved ones (on join); does not bump <see cref="Version"/>.</summary>
    /// <param name="entries">The saved entries, or null for none.</param>
    public void Load(IReadOnlyDictionary<string, byte[]>? entries)
    {
        _entries.Clear();
        foreach (var (key, bytes) in entries ?? new Dictionary<string, byte[]>())
        {
            _entries[key] = bytes;
        }
    }

    /// <summary>A copy of every entry, for a Player save.</summary>
    /// <returns>The entries.</returns>
    public IReadOnlyDictionary<string, byte[]> Snapshot() => new Dictionary<string, byte[]>(_entries, StringComparer.Ordinal);

    /// <inheritdoc/>
    public bool TryGet<T>(string key, PayloadCodec<T> codec, [MaybeNullWhen(false)] out T value)
    {
        ThreadCheck?.Invoke();
        ArgumentNullException.ThrowIfNull(codec);
        if (_entries.TryGetValue(key, out var bytes))
        {
            try
            {
                value = codec.Decode(bytes);
                return true;
            }
            catch (ProtocolMessageException)
            {
                // Stored with another codec (or an older schema): treated as absent.
            }
        }

        value = default;
        return false;
    }

    /// <inheritdoc/>
    public void Set<T>(string key, PayloadCodec<T> codec, T value)
    {
        ThreadCheck?.Invoke();
        ArgumentException.ThrowIfNullOrEmpty(key);
        ArgumentNullException.ThrowIfNull(codec);
        if (key.Length > MaxKeyLength)
        {
            throw new ArgumentException($"Player data keys have at most {MaxKeyLength} characters.", nameof(key));
        }

        if (!_entries.ContainsKey(key) && _entries.Count >= MaxEntries)
        {
            throw new InvalidOperationException($"A Player keeps at most {MaxEntries} data entries.");
        }

        _entries[key] = codec.Encode(value);
        Version++;
    }

    /// <summary>
    /// The entries whose key starts with <paramref name="prefix"/> (Player Flags use <c>flag.</c>, M16
    /// §18.4), in key order. No thread check: the Room's own events read it during the Tick; the
    /// Flags API checks the thread itself.
    /// </summary>
    /// <param name="prefix">The key prefix.</param>
    /// <returns>The keys and bytes.</returns>
    public IReadOnlyList<KeyValuePair<string, byte[]>> EntriesStartingWith(string prefix)
    {
        ArgumentNullException.ThrowIfNull(prefix);
        return [.. _entries.Where(entry => entry.Key.StartsWith(prefix, StringComparison.Ordinal)).OrderBy(entry => entry.Key, StringComparer.Ordinal)];
    }

    /// <summary>
    /// Stores an engine-owned entry without the key length and entry limits of <see cref="Set{T}"/>
    /// (Player Flags: <c>flag.</c> plus a 64-character name, with their own limit of 256); bumps
    /// <see cref="Version"/>.
    /// </summary>
    /// <param name="key">The key.</param>
    /// <param name="bytes">The encoded value.</param>
    public void SetEngineEntry(string key, byte[] bytes)
    {
        ThreadCheck?.Invoke();
        ArgumentException.ThrowIfNullOrEmpty(key);
        ArgumentNullException.ThrowIfNull(bytes);
        _entries[key] = bytes;
        Version++;
    }

    /// <inheritdoc/>
    public bool Remove(string key)
    {
        ThreadCheck?.Invoke();
        if (!_entries.Remove(key))
        {
            return false;
        }

        Version++;
        return true;
    }
}
