namespace ToyArtEngine.Server.Health;

/// <summary>Body of <c>/healthz</c>: always <c>{"status":"ok"}</c>.</summary>
/// <param name="Status">"ok".</param>
internal sealed record HealthResponse(string Status);

/// <summary>Body of <c>/readyz</c> (§7).</summary>
/// <param name="Status">"ready" or "unready".</param>
/// <param name="Checks">Every readiness check and its result.</param>
internal sealed record ReadinessResponse(string Status, IReadOnlyList<ReadinessCheckResult> Checks);

/// <summary>One readiness check in a <see cref="ReadinessResponse"/>.</summary>
/// <param name="Name">The check name.</param>
/// <param name="Ready">Its result.</param>
internal sealed record ReadinessCheckResult(string Name, bool Ready);
