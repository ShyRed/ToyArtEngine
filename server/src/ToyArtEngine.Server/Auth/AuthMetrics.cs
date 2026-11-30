using System.Diagnostics.Metrics;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// The Account and auth instruments of §6.4 on the engine meter (<see cref="ToyArtMetrics.MeterName"/>):
/// <c>toyart.accounts.created</c> (tag <c>kind</c>), <c>toyart.auth.signins</c> (tags <c>provider</c>,
/// <c>result</c>) and <c>toyart.auth.refreshes</c> (tag <c>result</c>). The meter factory hands out
/// one meter per name, so these instruments sit next to the other engine instruments.
/// </summary>
internal sealed class AuthMetrics
{
    /// <summary><c>kind</c> of a new Guest Account.</summary>
    public const string Guest = "guest";

    /// <summary><c>kind</c> of a new registered Account.</summary>
    public const string Registered = "registered";

    /// <summary>Sign-in <c>result</c>: signed in.</summary>
    public const string Success = "success";

    /// <summary>Sign-in <c>result</c>: rejected credentials.</summary>
    public const string Failure = "failure";

    /// <summary>Sign-in <c>result</c>: the Account is locked.</summary>
    public const string Locked = "locked";

    /// <summary>Refresh <c>result</c>: a new token was issued.</summary>
    public const string Rotated = "rotated";

    /// <summary>Refresh <c>result</c>: unknown, expired or revoked token.</summary>
    public const string Rejected = "rejected";

    /// <summary>Refresh <c>result</c>: an already-used token; its Session was revoked.</summary>
    public const string Reused = "reused";

    private readonly Counter<long> _accountsCreated;
    private readonly Counter<long> _signIns;
    private readonly Counter<long> _refreshes;

    /// <summary>Creates the instruments on the engine meter.</summary>
    /// <param name="meterFactory">The host's meter factory.</param>
    public AuthMetrics(IMeterFactory meterFactory)
    {
        ArgumentNullException.ThrowIfNull(meterFactory);
        var meter = meterFactory.Create(ToyArtMetrics.MeterName);
        _accountsCreated = meter.CreateCounter<long>("toyart.accounts.created", description: "Accounts created, by kind.");
        _signIns = meter.CreateCounter<long>("toyart.auth.signins", description: "Sign-in attempts, by provider and result.");
        _refreshes = meter.CreateCounter<long>("toyart.auth.refreshes", description: "Refresh-token presentations, by result.");
    }

    /// <summary>Counts a new Account.</summary>
    /// <param name="kind"><see cref="Guest"/> or <see cref="Registered"/>.</param>
    public void AccountCreated(string kind) => _accountsCreated.Add(1, new KeyValuePair<string, object?>("kind", kind));

    /// <summary>Counts a sign-in attempt.</summary>
    /// <param name="provider">The provider name.</param>
    /// <param name="result"><see cref="Success"/>, <see cref="Failure"/> or <see cref="Locked"/>.</param>
    public void SignIn(string provider, string result) => _signIns.Add(
        1, new KeyValuePair<string, object?>("provider", provider), new KeyValuePair<string, object?>("result", result));

    /// <summary>Counts a refresh.</summary>
    /// <param name="result"><see cref="Rotated"/>, <see cref="Rejected"/> or <see cref="Reused"/>.</param>
    public void Refresh(string result) => _refreshes.Add(1, new KeyValuePair<string, object?>("result", result));
}
