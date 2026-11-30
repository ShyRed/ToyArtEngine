namespace ToyArtEngine.Server.Security;

/// <summary>Engine defaults of the security headers (§6.1).</summary>
public static class ToyArtSecurityDefaults
{
    /// <summary>
    /// The default Content-Security-Policy of served HTML. <c>'wasm-unsafe-eval'</c> is required by
    /// Rapier and the mesh/texture decoders; <c>'unsafe-inline'</c> styles by three.js, the Overlay and
    /// Vite's style injection (scripts stay strict). Development adds <c>ws: wss:</c> to <c>connect-src</c>.
    /// </summary>
    public const string ContentSecurityPolicy =
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; " +
        "worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; " +
        "form-action 'self'; frame-ancestors 'self'";
}
