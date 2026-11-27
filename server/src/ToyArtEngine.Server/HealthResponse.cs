namespace ToyArtEngine.Server;

/// <summary>Body of <c>GET /api/health</c>.</summary>
/// <param name="Status">Always <c>"ok"</c> when the server is running.</param>
/// <param name="Version">The ToyArtEngine server version, e.g. <c>"0.1.0"</c>.</param>
public sealed record HealthResponse(string Status, string Version);
