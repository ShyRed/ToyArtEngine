using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay.Internal.Kit;
using ToyArtEngine.Server.Realtime;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Gameplay.Internal.WorldEdits;

/// <summary>Decides whether an Account is a Project editor (<c>OpenWorld:EditPermission = Editors</c>).</summary>
internal interface IProjectEditorCheck
{
    /// <summary>True when <paramref name="accountId"/> may edit as a Project editor.</summary>
    /// <param name="accountId">The Account.</param>
    /// <param name="cancellationToken">Cancels the lookups.</param>
    /// <returns>Whether the Account is an editor.</returns>
    Task<bool> IsEditorAsync(string accountId, CancellationToken cancellationToken);
}

/// <summary>
/// The built-in Game Actions <c>EditKitPiece</c> (112) and <c>EditTerrain</c> (113) (M13 contract
/// §3.4, §13.2, SEC-18; M16 §18.3). On the Room thread, in arrival order: the permission
/// (<c>OpenWorld:EditPermission</c>; <c>Editors</c> uses the Critical Live Preview check, TAE8951),
/// the build range (<c>Gameplay:BuildRange</c>, TAE8967; Project editors are exempt), the
/// per-Account quota (TAE8952), the build rules (<see cref="IBuildRules"/>), then validation and
/// application (TAE8953, TAE8954, TAE8940) and the rules' charge or refund. The engine's own
/// per-Player rate limit is raised so the quota is what clients meet.
/// </summary>
internal static class WorldEditActions
{
    /// <summary>The engine's checks of both actions: any time, and a per-Player rate far above any quota.</summary>
    private static readonly GameActionOptions Options = new() { RequirePlacedCharacter = false, MaxPerSecond = 1000 };

    /// <summary>The two actions of <paramref name="room"/>.</summary>
    /// <param name="room">The Room.</param>
    /// <returns>The entries.</returns>
    public static IEnumerable<GameActionEntry> For(Room room)
    {
        yield return new BuiltInGameAction<EditKitPieceRequest, EditKitPieceResult>(
            EngineActions.EditKitPiece, Options, (context, request) => EditKitPieceAsync(room, context, request));
        yield return new BuiltInGameAction<EditTerrainRequest, EditTerrainResult>(
            EngineActions.EditTerrain, Options, (context, request) => EditTerrainAsync(room, context, request));
    }

    /// <summary>The permission check of an edit or a build (TAE8951); null when allowed.</summary>
    /// <param name="room">The Room.</param>
    /// <param name="context">The call.</param>
    /// <param name="action">The action name (logs).</param>
    /// <returns>The refusal, or null.</returns>
    public static async ValueTask<GameError?> PermissionRefusalAsync(Room room, GameActionContext context, string action)
    {
        var settings = room.WorldEditSettings;
        var allowed = settings.Permission switch
        {
            EditPermission.Players => true,
            EditPermission.Editors => await IsEditorAsync(room, context).ConfigureAwait(true),
            _ => false,
        };
        if (allowed)
        {
            return null;
        }

        var error = ServerErrors.EditNotAllowed(settings.Permission.ToString());
        WorldEditsLog.EditRefused(room.Logger, error.Code, room.Id, action, context.Player.PlayerId, error.What);
        room.RecordWorldEdit(KindOf(action), error.Code);
        return EngineGameErrors.EditNotAllowed;
    }

    /// <summary>
    /// The build range check (<c>Gameplay:BuildRange</c>, TAE8967; M16 §18.3): a Player build must be
    /// within range of its Player Character; a Project editor builds anywhere. Null when allowed.
    /// </summary>
    /// <param name="room">The Room.</param>
    /// <param name="context">The call.</param>
    /// <param name="action">The action name (logs).</param>
    /// <param name="position">Where the build happens.</param>
    /// <param name="horizontal">Measure in the xz plane only (terrain brushes).</param>
    /// <returns>The refusal, or null.</returns>
    public static async ValueTask<GameError?> RangeRefusalAsync(Room room, GameActionContext context, string action, Vector3d position, bool horizontal)
    {
        if (BuildChecks.InRange(room.GameplaySettings.Kit, context.Player, position, horizontal) || await IsEditorAsync(room, context).ConfigureAwait(true))
        {
            return null;
        }

        KitLog.ActionRefused(room.Logger, ToyArtErrorCodes.TooFar, room.Id, action, context.Player.PlayerId, "beyond Gameplay:BuildRange");
        room.RecordWorldEdit(KindOf(action), ToyArtErrorCodes.TooFar);
        return EngineGameErrors.TooFar;
    }

    /// <summary>The per-Account quota (TAE8952); null when a token was taken.</summary>
    /// <param name="room">The Room.</param>
    /// <param name="context">The call.</param>
    /// <param name="action">The action name (logs).</param>
    /// <returns>The refusal, or null.</returns>
    public static GameError? QuotaRefusal(Room room, GameActionContext context, string action)
    {
        if (room.TryTakeEditQuota(context.Player.AccountId))
        {
            return null;
        }

        var error = ServerErrors.EditRateLimited(room.WorldEditSettings.EditsPerSecond);
        WorldEditsLog.EditRefused(room.Logger, error.Code, room.Id, action, context.Player.PlayerId, error.What);
        room.RecordWorldEdit(KindOf(action), error.Code);
        return EngineGameErrors.EditRateLimited;
    }

    /// <summary>The Game error of an edit that failed to apply, or null for another exception.</summary>
    /// <param name="exception">The exception.</param>
    /// <returns>The error.</returns>
    public static GameError? ToGameError(ToyArtException exception) => exception.Code switch
    {
        ToyArtErrorCodes.ChunkNotLoaded => EngineGameErrors.ChunkNotLoaded,
        ToyArtErrorCodes.InvalidEdit => EngineGameErrors.InvalidEdit,
        ToyArtErrorCodes.EditLayerLimit => new GameError(ToyArtErrorCodes.EditLayerLimit, EngineGameErrors.InvalidEdit.Key),
        _ => null,
    };

    private static async ValueTask<GameActionOutcome<EditKitPieceResult>> EditKitPieceAsync(Room room, GameActionContext context, EditKitPieceRequest request)
    {
        var chunk = new ChunkKey(request.ChunkX, request.ChunkZ);
        var edit = request.Edit ?? new KitPieceEdit();
        var position = KitPieceCentre(chunk, edit);
        var build = KitPieceBuild(room, context, chunk, edit, position);
        if (await RefusalAsync(room, context, "EditKitPiece", build, horizontal: false).ConfigureAwait(true) is { } refused)
        {
            return refused;
        }

        try
        {
            build = KitPieceBuild(room, context, chunk, edit, position); // The cell may have changed while the checks ran.
            var charge = edit.Remove ? null : BuildCharges.Entry(BuildCharges.For(room.Services.Gameplay, build.What));
            var op = room.KitPieceEdit(chunk, edit, byPlayer: true, charge);
            room.RecordWorldEdit("kitPiece", "ok");
            if (op is not null && !edit.Remove)
            {
                room.BuildRules.Charge(build);
            }
            else if (op is not null && build.Charged is not null)
            {
                // Exactly what the piece was charged. A piece nobody paid for refunds nothing, and
                // removing an empty cell (no op) changes nothing.
                room.BuildRules.Refund(build);
            }

            var seq = op?.Seq ?? room.ChunkEditLayers.LastSeq(chunk);
            return new EditKitPieceResult { Op = new EditOpRef { ChunkX = chunk.X, ChunkZ = chunk.Z, Seq = Math.Max(1, seq) } };
        }
        catch (ToyArtException exception) when (ToGameError(exception) is { } error)
        {
            WorldEditsLog.EditRefused(room.Logger, exception.Code, room.Id, "EditKitPiece", context.Player.PlayerId, exception.What);
            room.RecordWorldEdit("kitPiece", exception.Code);
            return error;
        }
    }

    private static async ValueTask<GameActionOutcome<EditTerrainResult>> EditTerrainAsync(Room room, GameActionContext context, EditTerrainRequest request)
    {
        var stroke = BrushStrokes.FromRequest(request);
        var build = new BuildContext(room.GameRoom, context.Player, BuildChecks.Terrain(request.Mode), BuildChecks.FromMm(stroke.CenterXMm, 0, stroke.CenterZMm), Removing: false);
        if (await RefusalAsync(room, context, "EditTerrain", build, horizontal: true).ConfigureAwait(true) is { } refused)
        {
            return refused;
        }

        try
        {
            var ops = room.TerrainEdit(stroke, byPlayer: true);
            room.RecordWorldEdit("terrain", "ok");
            room.BuildRules.Charge(build);
            return new EditTerrainResult { Ops = [.. ops.Select(op => new EditOpRef { ChunkX = op.Chunk.X, ChunkZ = op.Chunk.Z, Seq = op.Seq })] };
        }
        catch (ToyArtException exception) when (ToGameError(exception) is { } error)
        {
            WorldEditsLog.EditRefused(room.Logger, exception.Code, room.Id, "EditTerrain", context.Player.PlayerId, exception.What);
            room.RecordWorldEdit("terrain", exception.Code);
            return error;
        }
    }

    /// <summary>
    /// The build of a Kit Piece edit: a placement names the client's piece; a removal names the piece
    /// in the cell, with the charge recorded when it was placed (none for a piece nobody paid).
    /// </summary>
    private static BuildContext KitPieceBuild(Room room, GameActionContext context, ChunkKey chunk, KitPieceEdit edit, Vector3d position)
    {
        if (!edit.Remove)
        {
            return new BuildContext(room.GameRoom, context.Player, BuildChecks.KitPiece(edit.Kit, edit.Piece), position, Removing: false);
        }

        var placed = room.KitPieceOpAt(chunk, edit);
        var charge = placed is null ? null : BuildCharges.Of(placed);
        var what = charge?.What ?? BuildChecks.KitPiece(edit.Kit, placed?.KitPiece?.Piece ?? edit.Piece);
        return new BuildContext(room.GameRoom, context.Player, what, position, Removing: true) { Charged = charge?.Cost };
    }

    /// <summary>The permission, the build range, the quota, then the build rules; null when the edit may proceed.</summary>
    private static async ValueTask<GameError?> RefusalAsync(Room room, GameActionContext context, string action, BuildContext build, bool horizontal)
    {
        if (await PermissionRefusalAsync(room, context, action).ConfigureAwait(true) is { } denied)
        {
            return denied;
        }

        if (await RangeRefusalAsync(room, context, action, build.Position, horizontal).ConfigureAwait(true) is { } tooFar)
        {
            return tooFar;
        }

        if (QuotaRefusal(room, context, action) is { } limited)
        {
            return limited;
        }

        return await room.BuildRules.CheckAsync(build).ConfigureAwait(true);
    }

    /// <summary>The centre of a Kit Piece cell in metres: the Chunk origin plus the cell's middle.</summary>
    private static Vector3d KitPieceCentre(ChunkKey chunk, KitPieceEdit edit)
    {
        var cell = edit.CellSizeMm / 1000.0;
        return new Vector3d(
            (chunk.X * (double)ChunkKey.ChunkSizeM) + ((edit.X + 0.5) * cell),
            edit.Y * (edit.LayerHeightMm / 1000.0),
            (chunk.Z * (double)ChunkKey.ChunkSizeM) + ((edit.Z + 0.5) * cell));
    }

    /// <summary>The op kind an action writes (the <c>kind</c> tag of <c>toyart.openworld.edits</c>).</summary>
    private static string KindOf(string action) => action switch
    {
        "EditTerrain" => "terrain",
        "EditKitPiece" => "kitPiece",
        _ => "prefab",
    };

    /// <summary>The editor check: a registered <see cref="IProjectEditorCheck"/>, else the Critical Live Preview permission; nobody when neither exists.</summary>
    private static async Task<bool> IsEditorAsync(Room room, GameActionContext context)
    {
        var provider = room.Services.Provider;
        try
        {
            if (provider.GetService<IProjectEditorCheck>() is { } check)
            {
                return await check.IsEditorAsync(context.Player.AccountId, context.Aborted).ConfigureAwait(true);
            }

            if (provider.GetService<CriticalPreviewPermission>() is { } preview)
            {
                return await preview.MayPreviewAsync(context.Player.AccountId, context.Aborted).ConfigureAwait(true);
            }
        }
        catch (Exception exception) when (exception is not OutOfMemoryException and not OperationCanceledException)
        {
            return false; // The Account could not be read: no edit rather than a failed action.
        }

        return false;
    }
}
