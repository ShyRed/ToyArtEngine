using System.Collections.Concurrent;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Testing;

/// <summary>The fake connection of a <see cref="FixturePlayer"/>: records everything its Room sends.</summary>
internal sealed class FixtureClient : IRoomClient
{
    private readonly ConcurrentQueue<IProtocolMessage> _messages = new();

    /// <inheritdoc/>
    public string ConnectionId { get; } = RoomIds.NewConnectionId();

    /// <inheritdoc/>
    public int PendingMessages => 0;

    /// <summary>True once the Room disconnected this client.</summary>
    public bool Disconnected { get; private set; }

    /// <summary>Everything sent so far, Snapshots included, in order.</summary>
    public IReadOnlyList<IProtocolMessage> Messages => [.. _messages];

    /// <inheritdoc/>
    public void Send(IProtocolMessage message) => _messages.Enqueue(message);

    /// <inheritdoc/>
    public bool TryEnqueueSnapshot(Snapshot snapshot)
    {
        _messages.Enqueue(snapshot);
        return true;
    }

    /// <inheritdoc/>
    public void Disconnect(DisconnectReason reason, ToyArtException error)
    {
        ArgumentNullException.ThrowIfNull(error);
        Disconnected = true;
        _messages.Enqueue(new Disconnect { Reason = reason, Code = error.Code, Message = error.What });
    }

    /// <summary>The first message of type <typeparamref name="T"/> matching <paramref name="match"/>, or null.</summary>
    /// <typeparam name="T">The message type.</typeparam>
    /// <param name="match">The condition.</param>
    /// <returns>The message, or null.</returns>
    public T? Find<T>(Func<T, bool> match)
        where T : class, IProtocolMessage => _messages.OfType<T>().FirstOrDefault(match);
}
