using System.Security.Claims;

namespace ToyArtEngine.Server.Auth;

/// <summary>Reads the claims <see cref="ToyArtAuthenticationHandler"/> puts on a signed-in request.</summary>
internal static class ToyArtClaims
{
    /// <summary>The signed-in Account id; throws when the request is not authenticated (endpoints behind a policy only).</summary>
    /// <param name="user">The request's user.</param>
    /// <returns>The Account id.</returns>
    public static string AccountId(ClaimsPrincipal user)
    {
        ArgumentNullException.ThrowIfNull(user);
        return user.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? throw new InvalidOperationException("The request has no signed-in Account; the endpoint needs a ToyArt policy.");
    }

    /// <summary>The Session id of the access token, or null.</summary>
    /// <param name="user">The request's user.</param>
    /// <returns>The Session id.</returns>
    public static string? SessionId(ClaimsPrincipal user)
    {
        ArgumentNullException.ThrowIfNull(user);
        return user.FindFirstValue(ToyArtAuthenticationHandler.SessionClaim);
    }
}
