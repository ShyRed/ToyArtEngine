using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// The realtime endpoint <c>GET /ws</c> (M09 contract §9.1, SRV-04). It is anonymous: the
/// <c>Hello</c> message authenticates, so the Access Token never appears in the URL. Before the
/// upgrade: a foreign <c>Origin</c> answers 403 (TAE8901), a request that is no WebSocket upgrade or
/// offers neither <c>toyart-msgpack</c> nor <c>toyart-json</c> answers 400 (TAE8903). A
/// <c>toyart-json</c> connection on a server without JSON debug mode gets <c>Refused
/// jsonDebugDisabled</c> (TAE8915) as JSON and is closed.
/// </summary>
public static class RealtimeEndpoints
{
    /// <summary>The path of the realtime endpoint.</summary>
    public const string Path = "/ws";

    /// <summary>Maps <c>GET /ws</c>; called by <c>MapToyArtEngine</c> after <c>UseWebSockets</c>.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    internal static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
        endpoints.MapGet(Path, HandleAsync).AllowAnonymous();
    }

    private static async Task HandleAsync(HttpContext context)
    {
        var hub = context.RequestServices.GetRequiredService<RealtimeHub>();
        if (!RealtimeOriginPolicy.IsAllowed(context.Request, hub.Options, hub.IsDevelopment))
        {
            var origin = context.Request.Headers.Origin.ToString();
            var error = ServerErrors.WebSocketOriginRefused(origin);
            RealtimeLog.OriginRefused(hub.Logger, error.Code, origin);
            await ProblemResults.WriteAsync(context, error).ConfigureAwait(false);
            return;
        }

        if (!context.WebSockets.IsWebSocketRequest)
        {
            await RefuseUpgradeAsync(context, hub, "the request is not a WebSocket upgrade").ConfigureAwait(false);
            return;
        }

        var offered = context.WebSockets.WebSocketRequestedProtocols;
        var subprotocol = offered.Contains(RealtimeCodec.MessagePackSubprotocol) ? RealtimeCodec.MessagePackSubprotocol
            : offered.Contains(RealtimeCodec.JsonSubprotocol) ? RealtimeCodec.JsonSubprotocol
            : null;
        if (subprotocol is null)
        {
            await RefuseUpgradeAsync(context, hub, "neither toyart-msgpack nor toyart-json is offered as subprotocol").ConfigureAwait(false);
            return;
        }

        var encoding = RealtimeCodec.EncodingOf(subprotocol)!.Value;
        using var socket = await context.WebSockets.AcceptWebSocketAsync(subprotocol).ConfigureAwait(false);
        Refused? refusal = null;
        if (encoding == RealtimeEncoding.Json && !hub.JsonDebugAllowed)
        {
            var error = ServerErrors.JsonDebugDisabled();
            refusal = new Refused { Reason = RefusalReason.JsonDebugDisabled, Code = error.Code, ServerProtocolVersion = ProtocolInfo.Version, Message = error.What };
        }

        var connection = new RealtimeConnection(socket, encoding, hub, context.RequestAborted);
        await connection.RunAsync(refusal).ConfigureAwait(false);
    }

    private static Task RefuseUpgradeAsync(HttpContext context, RealtimeHub hub, string reason)
    {
        var error = ServerErrors.RealtimeHandshakeFailed(reason);
        RealtimeLog.UpgradeRefused(hub.Logger, error.Code, reason);
        return ProblemResults.WriteAsync(context, error);
    }
}
