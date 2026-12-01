using Microsoft.AspNetCore.Http;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// The <c>/ws</c> origin rule (M09 contract §9.1, SEC-13): no <c>Origin</c> header (a non-browser
/// client) is allowed; otherwise the origin must be the request's own (scheme, host and port after
/// forwarded headers), one of <c>Realtime:AllowedOrigins</c> (exact, case-insensitive) or, in
/// Development, the origin of <c>Dev:ViteUrl</c>.
/// </summary>
internal static class RealtimeOriginPolicy
{
    /// <summary>True when <paramref name="request"/> may open the realtime connection.</summary>
    /// <param name="request">The upgrade request.</param>
    /// <param name="options">The root options.</param>
    /// <param name="development">True in Development.</param>
    /// <returns>Whether the origin is allowed.</returns>
    public static bool IsAllowed(HttpRequest request, ToyArtOptions options, bool development)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(options);
        var origin = request.Headers.Origin.ToString();
        if (origin.Length == 0)
        {
            return true;
        }

        if (SameOrigin(origin, request.Scheme + "://" + request.Host.Value))
        {
            return true;
        }

        if (options.Realtime.AllowedOrigins.Exists(allowed => string.Equals(allowed.TrimEnd('/'), origin, StringComparison.OrdinalIgnoreCase)))
        {
            return true;
        }

        return development && SameOrigin(origin, options.Dev.ViteUrl);
    }

    /// <summary>True when both name the same scheme, host and port (default ports made explicit).</summary>
    private static bool SameOrigin(string origin, string other) =>
        Uri.TryCreate(origin, UriKind.Absolute, out var left)
        && Uri.TryCreate(other, UriKind.Absolute, out var right)
        && string.Equals(left.Scheme, right.Scheme, StringComparison.OrdinalIgnoreCase)
        && string.Equals(left.Host, right.Host, StringComparison.OrdinalIgnoreCase)
        && left.Port == right.Port;
}
