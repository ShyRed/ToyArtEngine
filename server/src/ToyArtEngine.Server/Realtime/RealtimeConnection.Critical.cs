using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// The connection side of a live preview (M12 contract §10.4): the sender must be in a Room and
/// allowed to write the Project's documents (TAE8948), the preview must be for the Room's Level
/// (TAE8949) and its setting must keep the Level Recipe format rules (TAE8944); then a
/// <see cref="CriticalParamsCommand"/> goes to the Room. Refusals are answered at once with
/// <c>CriticalParamsResult{ ok: false }</c>.
/// </summary>
internal sealed partial class RealtimeConnection
{
    private async Task DispatchCriticalParamsAsync(Player player, CriticalParams message)
    {
        if (player.Room is not { } room || !await MayPreviewAsync(player).ConfigureAwait(false))
        {
            RefusePreview(player, message, ToyArtErrorCodes.CriticalPreviewForbidden, player.Room is null ? "not in a Room" : "not a Project editor");
            return;
        }

        if (message.Level != room.Level)
        {
            RefusePreview(player, message, ToyArtErrorCodes.CriticalPreviewWrongLevel, ServerErrors.CriticalPreviewWrongLevel(message.Level, room.Level).What);
            return;
        }

        var problems = new List<string>();
        if (message.Recipe is { } setting && LevelRecipeReader.FromSetting(setting, problems) is null)
        {
            RefusePreview(player, message, ToyArtErrorCodes.InvalidLevelRecipe, string.Join("; ", problems));
            return;
        }

        if (!RoomManager.PostToRoom(player, new CriticalParamsCommand(player, this, message)))
        {
            RefusePreview(player, message, ToyArtErrorCodes.CriticalPreviewForbidden, "not in a Room");
        }
    }

    private async Task<bool> MayPreviewAsync(Player player)
    {
        try
        {
            return await _hub.CriticalPreview.MayPreviewAsync(player.AccountId, _abort.Token).ConfigureAwait(false);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException and not OperationCanceledException)
        {
            return false; // The Account could not be read: no preview rather than a closed connection.
        }
    }

    private void RefusePreview(Player player, CriticalParams message, string code, string reason)
    {
        CriticalRoomsLog.PreviewRefused(_hub.Logger, code, message.RequestId, player.PlayerId, reason);
        Send(new CriticalParamsResult { RequestId = message.RequestId, Ok = false, Code = code, Revision = 0 });
    }
}
