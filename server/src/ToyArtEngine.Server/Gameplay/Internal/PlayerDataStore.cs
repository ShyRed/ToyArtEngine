using System.Diagnostics.CodeAnalysis;
using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// The Game data of one Player (<c>IPlayerData</c>, saved with the Player save, §10.5): payload bytes
/// by key, written and read with the Game's payload codecs. Room thread only.
/// </summary>
/// <param name="checkThread">Throws off the Room thread (TAE8923, Development).</param>
internal sealed class PlayerDataStore(Action checkThread) : IPlayerData
{
    private readonly Dictionary<string, byte[]> _entries = new(StringComparer.Ordinal);

    /// <summary>Bumped by every change (the persistence side saves when it moved).</summary>
    public uint Revision { get; private set; }

    /// <summary>A copy of every entry (for the Player save; Room thread).</summary>
    /// <returns>Payload bytes by key.</returns>
    public IReadOnlyDictionary<string, byte[]> Snapshot() => new Dictionary<string, byte[]>(_entries, StringComparer.Ordinal);

    /// <summary>Fills the store from a Player save.</summary>
    /// <param name="entries">The saved entries.</param>
    public void Restore(IReadOnlyDictionary<string, byte[]> entries)
    {
        _entries.Clear();
        foreach (var (key, value) in entries)
        {
            _entries[key] = value;
        }
    }

    /// <inheritdoc/>
    public bool TryGet<T>(string key, PayloadCodec<T> codec, [MaybeNullWhen(false)] out T value)
    {
        checkThread();
        ArgumentNullException.ThrowIfNull(key);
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
                // Saved with another codec version: treated as absent.
            }
        }

        value = default;
        return false;
    }

    /// <inheritdoc/>
    public void Set<T>(string key, PayloadCodec<T> codec, T value)
    {
        checkThread();
        ArgumentException.ThrowIfNullOrEmpty(key);
        ArgumentNullException.ThrowIfNull(codec);
        _entries[key] = codec.Encode(value);
        Revision++;
    }

    /// <inheritdoc/>
    public bool Remove(string key)
    {
        checkThread();
        ArgumentNullException.ThrowIfNull(key);
        if (!_entries.Remove(key))
        {
            return false;
        }

        Revision++;
        return true;
    }
}
