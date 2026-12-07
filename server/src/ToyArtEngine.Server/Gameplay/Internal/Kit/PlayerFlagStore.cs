using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Persistence;

namespace ToyArtEngine.Server.Gameplay.Internal.Kit;

/// <summary>
/// The player-scope Flags of one member (M16 contract §18.4): stored in its Game data under
/// <c>flag.&lt;name&gt;</c> with the int32 codec, so they are saved with its Player Save and last
/// for the session for a guest seat (whose data is never saved). Room thread only.
/// </summary>
/// <param name="data">The member's Game data.</param>
/// <param name="checkThread">Throws off the Room thread (TAE8923, Development).</param>
internal sealed class PlayerFlagStore(PlayerDataStore data, Action checkThread) : FlagStore(checkThread)
{
    /// <summary>The Game data key prefix of a Player Flag.</summary>
    public const string KeyPrefix = "flag.";

    /// <inheritdoc/>
    public override IReadOnlyDictionary<string, int> Snapshot()
    {
        var values = new SortedDictionary<string, int>(StringComparer.Ordinal);
        foreach (var (key, bytes) in data.EntriesStartingWith(KeyPrefix))
        {
            var name = key[KeyPrefix.Length..];
            if (IsValidName(name) && TryDecode(bytes, out var value))
            {
                values[name] = value;
            }
        }

        return values;
    }

    /// <inheritdoc/>
    protected override int Count => data.EntriesStartingWith(KeyPrefix).Count;

    /// <inheritdoc/>
    protected override bool TryRead(string name, out int value) => data.TryGet(KeyPrefix + name, Int32Codec, out value);

    /// <inheritdoc/>
    protected override void Write(string name, int value) => data.SetEngineEntry(KeyPrefix + name, Int32Codec.Encode(value));

    private static bool TryDecode(byte[] bytes, out int value)
    {
        try
        {
            value = Int32Codec.Decode(bytes);
            return true;
        }
        catch (ProtocolMessageException)
        {
            value = 0;
            return false;
        }
    }
}
