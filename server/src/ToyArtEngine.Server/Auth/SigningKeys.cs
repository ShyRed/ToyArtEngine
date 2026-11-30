using ToyArtEngine.Server.Configuration;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// The HMAC keys of access tokens (§3, SEC-10): <see cref="Current"/> signs and validates,
/// <see cref="Previous"/> only validates (key rotation). In the host the keys come from
/// <see cref="SigningKeyResolver"/>, which owns the TAE8501/TAE8503 rules and the one warning about
/// a generated key. Keys are never logged (S2).
/// </summary>
internal sealed class SigningKeys
{
    /// <summary>Takes the keys the resolver settled at startup.</summary>
    /// <param name="resolver">The startup key resolver.</param>
    public SigningKeys(SigningKeyResolver resolver)
        : this(resolver.CurrentKey, resolver.PreviousKey)
    {
    }

    /// <summary>Keys given directly (tests).</summary>
    /// <param name="current">The signing key.</param>
    /// <param name="previous">An older key still accepted, or null.</param>
    public SigningKeys(byte[] current, byte[]? previous = null)
    {
        Current = current;
        Previous = previous;
    }

    /// <summary>The key that signs new tokens and validates them.</summary>
    public byte[] Current { get; }

    /// <summary>An older key that still validates tokens, or null.</summary>
    public byte[]? Previous { get; }
}
