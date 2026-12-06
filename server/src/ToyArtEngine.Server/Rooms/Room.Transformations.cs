using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// World Transformation Events in a Room (M16 contract §15.2, §18.2, §18.4, ADR 0108):
/// <c>Start</c> reads the <c>worldTransformation</c> document from the Project content, sets its
/// world Flag and sends <c>WorldTransformationStarted</c> to every member in the same Tick; a member
/// that joins while it runs gets the event with the original start time. A transformation runs until
/// its length passed. Room thread only.
/// </summary>
internal sealed partial class Room
{
    private readonly List<RunningTransformation> _transformations = [];
    private TransformationsView? _transformationsView;

    /// <summary>The Room's World Transformations (<c>IGameRoom.Transformations</c>).</summary>
    internal IWorldTransformations Transformations => _transformationsView ??= new TransformationsView(this);

    private bool StartTransformation(string transformationId)
    {
        ArgumentNullException.ThrowIfNull(transformationId);
        if (KitContent.Transformation(transformationId) is not { } document)
        {
            throw ServerErrors.UnknownWorldTransformation(transformationId);
        }

        if (WorldFlags.Get(document.Flag) != 0)
        {
            return false;
        }

        WorldFlags.Set(document.Flag, 1);
        var running = new RunningTransformation(document.Id, ServerTick, CurrentTimeMs, CurrentTimeMs + document.LengthMs);
        _transformations.Add(running);
        SendTransformation(running, playerId: null);
        return true;
    }

    private void ExpireTransformations(long nowMs) => _transformations.RemoveAll(running => nowMs >= running.EndTimeMs);

    private void ClearTransformations() => _transformations.Clear();

    private void SendRunningTransformations(RoomMember member)
    {
        foreach (var running in _transformations)
        {
            SendTransformation(running, member.Player.PlayerId);
        }
    }

    private void SendTransformation(RunningTransformation running, int? playerId)
    {
        var payload = EngineActions.WorldTransformationStarted.Payload.Encode(new WorldTransformationStartedEvent
        {
            Id = running.Id,
            ServerTick = running.StartTick,
            StartTimeMs = running.StartTimeMs,
        });
        SendGameEvent(EngineActions.WorldTransformationStarted.Tag, payload, playerId);
    }

    /// <summary>One running transformation.</summary>
    /// <param name="Id">The Asset ID.</param>
    /// <param name="StartTick">The server Tick it started in.</param>
    /// <param name="StartTimeMs">The server Unix ms it started at.</param>
    /// <param name="EndTimeMs">When its length has passed.</param>
    private sealed record RunningTransformation(string Id, uint StartTick, long StartTimeMs, long EndTimeMs);

    /// <summary><see cref="IWorldTransformations"/> over the Room (Room thread only; checked in Development, TAE8923).</summary>
    /// <param name="room">The Room.</param>
    private sealed class TransformationsView(Room room) : IWorldTransformations
    {
        public IReadOnlyList<string> Running
        {
            get
            {
                room.SyncContext.CheckOnRoomThread();
                return [.. room._transformations.Select(running => running.Id)];
            }
        }

        public bool Start(string transformationId)
        {
            room.SyncContext.CheckOnRoomThread();
            return room.StartTransformation(transformationId);
        }
    }
}
