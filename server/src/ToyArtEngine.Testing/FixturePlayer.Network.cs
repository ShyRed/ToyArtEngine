using ToyArtEngine.Protocol;

namespace ToyArtEngine.Testing;

/// <summary>What a <see cref="FixturePlayer"/>'s client received through its delay line (M24 contract §6.3).</summary>
public sealed partial class FixturePlayer
{
    /// <summary>
    /// Messages of type <typeparamref name="T"/> delivered to this Player so far, in order, after
    /// its <see cref="NetworkConditions"/> delay (at once without conditions).
    /// </summary>
    /// <typeparam name="T">The message type.</typeparam>
    /// <returns>A copy of the delivered messages.</returns>
    public IReadOnlyList<T> Received<T>()
        where T : IProtocolMessage =>
        [.. Client.Delivered().Select(entry => entry.Message).OfType<T>()];

    /// <summary>
    /// The server Tick at which the first delivered message of type <typeparamref name="T"/> matching
    /// <paramref name="where"/> arrived: the first Tick whose time is at or after its delivery time
    /// (a message sent and delivered within one Tick arrives at that Tick). Null before one arrived.
    /// </summary>
    /// <typeparam name="T">The message type.</typeparam>
    /// <param name="where">The condition (default: any).</param>
    /// <returns>The Tick, or null.</returns>
    public uint? ReceivedTick<T>(Func<T, bool>? where = null)
        where T : IProtocolMessage
    {
        foreach (var (message, tick) in Client.Delivered())
        {
            if (message is T typed && (where is null || where(typed)))
            {
                return tick;
            }
        }

        return null;
    }
}
