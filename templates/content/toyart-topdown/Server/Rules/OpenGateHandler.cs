using ToyArtEngine.Server.Gameplay;
using ToyGame.Server.Generated;

namespace ToyGame.Server.Rules;

/// <summary>
/// The Rule Handler of <c>OpenGate</c>: a Player who carries the key opens the garden gate for the
/// whole Room by setting the world Flag <see cref="GateFlag"/>. The Flag reaches every client
/// through the engine's <c>FlagsChanged</c> event, where the gate's Signal follows it
/// (<c>client/src/gate.ts</c>), and it is saved with the Game World, so the gate stays open.
/// </summary>
/// <remarks>
/// The client only asks; the server checks the inventory itself. The key stays with the Player, and
/// opening an open gate succeeds again with <c>alreadyOpen</c> true.
/// </remarks>
public sealed class OpenGateHandler : IGameActionHandler<OpenGateRequest, OpenGateResult>
{
    /// <summary>The item that opens the gate (a row of <c>client/content/tables/items.table.json</c>).</summary>
    public const string KeyItem = "key";

    /// <summary>The world Flag that is 1 once the gate is open (the gate's <c>gardenGate.flag</c>).</summary>
    public const string GateFlag = "gateOpen";

    /// <inheritdoc/>
    public ValueTask<GameActionOutcome<OpenGateResult>> HandleAsync(GameActionContext context, OpenGateRequest request)
    {
        ArgumentNullException.ThrowIfNull(context);
        return ValueTask.FromResult(Open(context.Room, context.Player));
    }

    private static GameActionOutcome<OpenGateResult> Open(IGameRoom room, IRoomPlayer player)
    {
        if (room.Flags.Get(GateFlag) != 0)
        {
            return new OpenGateResult { AlreadyOpen = true };
        }

        if (player.Inventory.Count(KeyItem) < 1)
        {
            return GameError.From(GameProtocol.OpenGateErrors.NeedKey);
        }

        room.Flags.Set(GateFlag, 1);
        return new OpenGateResult { AlreadyOpen = false };
    }
}
