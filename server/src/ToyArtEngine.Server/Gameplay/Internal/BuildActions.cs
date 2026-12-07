using System.Text;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay.Internal.Kit;
using ToyArtEngine.Server.Gameplay.Internal.WorldEdits;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// The built-in <c>BuildPlace</c> and <c>BuildRemove</c> (Build Mode, M16 contract §14, §18.3). A
/// build is a <c>place</c> op in the Edit Layer that carries the reserved
/// <see cref="EditOpPayloads.BuiltByEntry"/> (the building Account); only such Entities can be
/// removed with <c>BuildRemove</c>. Permission, build range and quota are the checks of
/// <see cref="WorldEditActions"/>; cost goes through the Room's <see cref="IBuildRules"/>, and the
/// charge is recorded with the op (<see cref="BuildCharges"/>) so a removal refunds exactly that.
/// </summary>
internal static class BuildActions
{
    /// <summary>
    /// <c>BuildPlace</c>: the Prefab is registered with <c>AddBuildable</c> (TAE8972), the edit
    /// permission (TAE8951), the build range (TAE8967), the quota (TAE8952) and the build rules
    /// (their error); then the place op, the charge and the new Stable ID.
    /// </summary>
    /// <param name="room">The Room.</param>
    /// <param name="context">The call.</param>
    /// <param name="request">The request.</param>
    /// <returns>The Stable ID, or the first failed check's error.</returns>
    public static async ValueTask<GameActionOutcome<BuildPlaceResult>> PlaceAsync(Room room, GameActionContext context, BuildPlaceRequest request)
    {
        if (!room.Services.Gameplay.Buildables.ContainsKey(request.Prefab))
        {
            return KitActions.Refuse(room, context, "BuildPlace", EngineGameErrors.NotBuildable, "not registered with AddBuildable");
        }

        var position = BuildChecks.FromMm(request.XMm, request.YMm, request.ZMm);
        var build = new BuildContext(room.GameRoom, context.Player, request.Prefab, position, Removing: false);
        if (await RefusalAsync(room, context, "BuildPlace", build, withQuota: true).ConfigureAwait(true) is { } refused)
        {
            return refused;
        }

        if (await room.BuildRules.CheckAsync(build).ConfigureAwait(true) is { } ruled)
        {
            return KitActions.Refuse(room, context, "BuildPlace", ruled, "refused by the build rules");
        }

        string stableId;
        try
        {
            var entries = BuildCharges.Entry(BuildCharges.For(room.Services.Gameplay, build.What));
            entries[EditOpPayloads.BuiltByEntry] = Encoding.UTF8.GetBytes(context.Player.AccountId);
            stableId = room.EditLayers.Place(request.Prefab, position, BuildChecks.Yaw(request.YawMdeg), null, entries);
        }
        catch (ToyArtException exception)
        {
            return KitActions.Refuse(room, context, "BuildPlace", WorldEditActions.ToGameError(exception) ?? EngineGameErrors.Failed, exception.What);
        }
        catch (Exception exception) when (exception is InvalidOperationException or ArgumentException)
        {
            return KitActions.Refuse(room, context, "BuildPlace", EngineGameErrors.Failed, exception.Message);
        }

        room.BuildRules.Charge(build);
        return new BuildPlaceResult { StableId = stableId };
    }

    /// <summary>
    /// <c>BuildRemove</c>: the Entity was placed by Build Mode and is still placed (TAE8973), the edit
    /// permission (TAE8951) and the build range (TAE8967); then the remove op and the refund.
    /// </summary>
    /// <param name="room">The Room.</param>
    /// <param name="context">The call.</param>
    /// <param name="request">The request.</param>
    /// <returns>An empty result, or the first failed check's error.</returns>
    public static async ValueTask<GameActionOutcome<BuildRemoveResult>> RemoveAsync(Room room, GameActionContext context, BuildRemoveRequest request)
    {
        if (FindBuild(room.EditLayers.All, request.StableId) is not { } placed)
        {
            return KitActions.Refuse(room, context, "BuildRemove", EngineGameErrors.NotRemovable, "not placed by Build Mode");
        }

        var entity = room.EntityByStableId(request.StableId);
        var position = (entity is null ? null : room.PositionOf(entity)) ?? placed.Position ?? default;
        var charge = BuildCharges.Of(placed);
        var build = new BuildContext(room.GameRoom, context.Player, charge?.What ?? placed.Prefab, position, Removing: true) { Charged = charge?.Cost };
        if (await RefusalAsync(room, context, "BuildRemove", build, withQuota: false).ConfigureAwait(true) is { } refused)
        {
            return refused;
        }

        try
        {
            if (!room.EditLayers.Remove(request.StableId))
            {
                return KitActions.Refuse(room, context, "BuildRemove", EngineGameErrors.NotRemovable, "already removed");
            }
        }
        catch (ToyArtException exception)
        {
            return KitActions.Refuse(room, context, "BuildRemove", WorldEditActions.ToGameError(exception) ?? EngineGameErrors.Failed, exception.What);
        }
        catch (InvalidOperationException exception)
        {
            return KitActions.Refuse(room, context, "BuildRemove", EngineGameErrors.Failed, exception.Message);
        }

        if (charge is not null)
        {
            room.BuildRules.Refund(build); // Exactly what was charged; a build nobody was charged for refunds nothing.
        }

        return new BuildRemoveResult();
    }

    /// <summary>
    /// The place op of <paramref name="stableId"/> when Build Mode made it and no later op removed it;
    /// null otherwise. Every op of one Stable ID shares a Chunk, so the ops are in the order made.
    /// </summary>
    /// <param name="ops">Every Edit op.</param>
    /// <param name="stableId">The Stable ID.</param>
    /// <returns>The place op.</returns>
    public static EditOperation? FindBuild(IReadOnlyList<EditOperation> ops, string stableId)
    {
        EditOperation? placed = null;
        foreach (var op in ops)
        {
            if (op.StableId != stableId)
            {
                continue;
            }

            if (op.Kind == EditOpKind.Place)
            {
                placed = op.Components.ContainsKey(EditOpPayloads.BuiltByEntry) ? op : null;
            }
            else if (op.Kind == EditOpKind.Remove)
            {
                placed = null;
            }
        }

        return placed;
    }

    /// <summary>The permission, the build range and (for builds) the quota; null when the action may go on.</summary>
    private static async ValueTask<GameError?> RefusalAsync(Room room, GameActionContext context, string action, BuildContext build, bool withQuota)
    {
        if (await WorldEditActions.PermissionRefusalAsync(room, context, action).ConfigureAwait(true) is { } denied)
        {
            return denied;
        }

        if (await WorldEditActions.RangeRefusalAsync(room, context, action, build.Position, horizontal: false).ConfigureAwait(true) is { } tooFar)
        {
            return tooFar;
        }

        return withQuota ? WorldEditActions.QuotaRefusal(room, context, action) : null;
    }
}
