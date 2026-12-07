using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// The gameplay state of one Room member (M10 §8, §9): its inventory, Game data, the Rule Handler
/// view of it, its running Game Actions and its rate limits. Created when the member joins (from the
/// joined Player save), dropped when it leaves. Room thread only.
/// </summary>
internal sealed class PlayerGameplay
{
    /// <summary>Creates the state of <paramref name="member"/>.</summary>
    /// <param name="member">The member.</param>
    /// <param name="inventory">Its inventory.</param>
    /// <param name="data">Its Game data (the member's <see cref="RoomMember.PlayerData"/>, saved with its Player save).</param>
    /// <param name="view">How Rule Handlers see it.</param>
    public PlayerGameplay(RoomMember member, PlayerInventory inventory, PlayerDataStore data, Func<PlayerGameplay, IRoomPlayer> view)
    {
        Member = member;
        Inventory = inventory;
        Data = data;
        Flags = new Kit.PlayerFlagStore(data, () => data.ThreadCheck?.Invoke());
        View = view(this);
    }

    /// <summary>The Player Flags (M16 §18.4), kept in <see cref="Data"/>.</summary>
    public Kit.PlayerFlagStore Flags { get; }

    /// <summary>The member.</summary>
    public RoomMember Member { get; }

    /// <summary>The inventory.</summary>
    public PlayerInventory Inventory { get; }

    /// <summary>The Game data (<c>IPlayerData</c>).</summary>
    public PlayerDataStore Data { get; }

    /// <summary>The Rule Handler view.</summary>
    public IRoomPlayer View { get; }

    /// <summary>Rate and cooldown state per action tag.</summary>
    public GameActionLimits Limits { get; } = new();

    /// <summary>The Game Actions started and not answered yet.</summary>
    public List<PendingGameAction> Pending { get; } = [];

    /// <summary>
    /// The node <c>ChooseDialogue</c> answered last, by dialogue Asset ID (M16 §18.3): where the
    /// Player's conversation in that dialogue goes on. One entry per usable dialogue at most;
    /// dropped when the answer ends the dialogue.
    /// </summary>
    public Dictionary<string, string> DialogueNodes { get; } = new(StringComparer.Ordinal);

    /// <summary>The inventory revision last sent in <c>InventoryChanged</c>; null before the first.</summary>
    public uint? SentInventoryRevision { get; set; }
}

/// <summary>One running Game Action: who asked, which request, when it started, its abort token.</summary>
internal sealed class PendingGameAction : IDisposable
{
    private readonly CancellationTokenSource _aborted = new();

    /// <summary>Starts tracking one call.</summary>
    /// <param name="player">The caller's state.</param>
    /// <param name="client">The connection the result goes to.</param>
    /// <param name="entry">The action.</param>
    /// <param name="requestId">The request id to answer.</param>
    /// <param name="startedMs">Server Unix ms of the start.</param>
    public PendingGameAction(PlayerGameplay player, IRoomClient client, GameActionEntry entry, uint requestId, long startedMs)
    {
        Player = player;
        Client = client;
        Entry = entry;
        RequestId = requestId;
        StartedMs = startedMs;
    }

    /// <summary>The caller's state.</summary>
    public PlayerGameplay Player { get; }

    /// <summary>The connection the result goes to.</summary>
    public IRoomClient Client { get; }

    /// <summary>The action.</summary>
    public GameActionEntry Entry { get; }

    /// <summary>The request id.</summary>
    public uint RequestId { get; }

    /// <summary>Server Unix ms of the start.</summary>
    public long StartedMs { get; }

    /// <summary>True once answered, timed out or abandoned: a later completion is ignored.</summary>
    public bool Done { get; private set; }

    /// <summary>Cancelled at the timeout or when the caller leaves.</summary>
    public CancellationToken Aborted => _aborted.Token;

    /// <summary>Marks the call done (no answer is sent after this).</summary>
    public void MarkDone() => Done = true;

    /// <summary>Cancels <see cref="Aborted"/>; callbacks that throw are swallowed (the call is over anyway).</summary>
    public void Abort()
    {
        try
        {
            _aborted.Cancel();
        }
        catch (AggregateException)
        {
            // A handler's cancellation callback threw; the action is already answered.
        }
    }

    /// <inheritdoc/>
    public void Dispose() => _aborted.Dispose();
}
