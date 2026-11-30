using System.Net;
using System.Text.Json;

namespace ToyArtEngine.Server.Auth;

/// <summary>A way to sign in (built in: "password"). OAuth providers plug in here later (§9.3).</summary>
/// <remarks>The engine issues tokens for every <see cref="AuthProviderResult.Success"/>, so providers never see tokens.</remarks>
public interface IAuthProvider
{
    /// <summary>Lower-case name, ^[a-z][a-z0-9-]{0,31}$; the "provider" field of POST /api/auth/login.</summary>
    string Name { get; }

    /// <summary>Checks the sign-in request and names the Account it signs in, or the TAE code of the failure.</summary>
    /// <param name="request">The login body, the client address and the Account link helper.</param>
    /// <param name="cancellationToken">Aborts the sign-in.</param>
    /// <returns>The signed-in Account id, or an error code (e.g. TAE8601).</returns>
    ValueTask<AuthProviderResult> SignInAsync(AuthProviderRequest request, CancellationToken cancellationToken);
}

/// <summary>What an <see cref="IAuthProvider"/> gets for one sign-in.</summary>
/// <param name="Body">The JSON body of the login request.</param>
/// <param name="RemoteAddress">The client IP address, when known.</param>
/// <param name="Links">Find or create the Account linked to an external identity.</param>
public sealed record AuthProviderRequest(JsonElement Body, IPAddress? RemoteAddress, IAccountLinks Links);

/// <summary>The outcome of <see cref="IAuthProvider.SignInAsync"/>: an Account id or an error code.</summary>
/// <param name="AccountId">The signed-in Account, or null on failure.</param>
/// <param name="ErrorCode">The TAE code of the failure, or null on success.</param>
public sealed record AuthProviderResult(string? AccountId, string? ErrorCode)
{
    /// <summary>A successful sign-in of <paramref name="accountId"/>.</summary>
    /// <param name="accountId">The Account id.</param>
    /// <returns>The result.</returns>
    public static AuthProviderResult Success(string accountId) => new(accountId, null);

    /// <summary>A failed sign-in with a TAE code (e.g. <c>ToyArtErrorCodes.InvalidCredentials</c>).</summary>
    /// <param name="errorCode">The error code.</param>
    /// <returns>The result.</returns>
    public static AuthProviderResult Failure(string errorCode) => new(null, errorCode);
}

/// <summary>Links external identities to Accounts (for sign-in providers other than "password").</summary>
public interface IAccountLinks
{
    /// <summary>The Account linked to (provider, externalId); creates a registered Account without password when none is.</summary>
    /// <param name="provider">The provider name.</param>
    /// <param name="externalId">The identity's id at the provider.</param>
    /// <param name="displayName">Display name of a newly created Account.</param>
    /// <param name="cancellationToken">Aborts the lookup.</param>
    /// <returns>The Account id.</returns>
    ValueTask<string> FindOrCreateAsync(string provider, string externalId, string displayName, CancellationToken cancellationToken);
}
