using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace ToyArtEngine.Server.Auth;

/// <summary>The claims of a valid access token.</summary>
/// <param name="AccountId">The <c>sub</c>: the signed-in Account.</param>
/// <param name="SessionId">The <c>sid</c>: the Session (refresh-token family) it belongs to.</param>
/// <param name="Roles">The Account's roles when the token was issued.</param>
/// <param name="IssuedAt">The <c>iat</c>.</param>
/// <param name="ExpiresAt">The <c>exp</c>.</param>
internal sealed record AccessTokenClaims(
    string AccountId, string SessionId, IReadOnlyList<string> Roles, DateTimeOffset IssuedAt, DateTimeOffset ExpiresAt);

/// <summary>
/// <c>tae1</c> access tokens (§9.4, ADR 0057): <c>tae1.&lt;payload&gt;.&lt;mac&gt;</c>, where the payload is
/// base64url (no padding) of <c>{"v":1,"sub","sid","roles","iat","exp"}</c> and the MAC is
/// base64url of HMAC-SHA256(key, ASCII <c>"tae1." + payload</c>). One fixed algorithm, no negotiation.
/// </summary>
internal sealed class AccessTokens(SigningKeys keys)
{
    /// <summary>The prefix (and version) of every token.</summary>
    public const string Prefix = "tae1";

    /// <summary>The payload format version.</summary>
    public const int PayloadVersion = 1;

    /// <summary>How long after <c>exp</c> a token is still accepted (clock skew).</summary>
    public static readonly TimeSpan ClockSkew = TimeSpan.FromSeconds(30);

    /// <summary>Signs a new token.</summary>
    /// <param name="accountId">The Account.</param>
    /// <param name="sessionId">The Session.</param>
    /// <param name="roles">The Account's roles.</param>
    /// <param name="now">Issue time.</param>
    /// <param name="lifetime">How long the token is valid.</param>
    /// <returns>The token text.</returns>
    public string Issue(string accountId, string sessionId, IReadOnlyList<string> roles, DateTimeOffset now, TimeSpan lifetime)
    {
        ArgumentNullException.ThrowIfNull(roles);
        var buffer = new MemoryStream();
        using (var writer = new Utf8JsonWriter(buffer))
        {
            writer.WriteStartObject();
            writer.WriteNumber("v", PayloadVersion);
            writer.WriteString("sub", accountId);
            writer.WriteString("sid", sessionId);
            writer.WriteStartArray("roles");
            foreach (var role in roles)
            {
                writer.WriteStringValue(role);
            }

            writer.WriteEndArray();
            writer.WriteNumber("iat", now.ToUnixTimeSeconds());
            writer.WriteNumber("exp", (now + lifetime).ToUnixTimeSeconds());
            writer.WriteEndObject();
        }

        var payload = Base64Url.EncodeToString(buffer.ToArray());
        return Prefix + "." + payload + "." + Base64Url.EncodeToString(Mac(keys.Current, payload));
    }

    /// <summary>The claims of a well-formed, correctly signed, unexpired token; null otherwise.</summary>
    /// <param name="token">The token text from the Authorization header.</param>
    /// <param name="now">The current time.</param>
    /// <returns>The claims, or null when the token is invalid.</returns>
    public AccessTokenClaims? Validate(string token, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(token);
        var parts = token.Split('.');
        if (parts.Length != 3 || parts[0] != Prefix || !TryDecode(parts[2], out var mac) || !MacMatches(parts[1], mac))
        {
            return null;
        }

        if (!TryDecode(parts[1], out var payload))
        {
            return null;
        }

        var claims = ReadPayload(payload);
        return claims is not null && claims.ExpiresAt > now - ClockSkew ? claims : null;
    }

    private bool MacMatches(string payload, byte[] mac)
    {
        // Both keys are always checked, so the time taken does not reveal which key matched.
        var current = CryptographicOperations.FixedTimeEquals(Mac(keys.Current, payload), mac);
        var previous = keys.Previous is { } old && CryptographicOperations.FixedTimeEquals(Mac(old, payload), mac);
        return current | previous;
    }

    private static byte[] Mac(byte[] key, string payload) =>
        HMACSHA256.HashData(key, Encoding.ASCII.GetBytes(Prefix + "." + payload));

    private static bool TryDecode(string text, out byte[] bytes)
    {
        bytes = [];
        if (text.Length == 0 || !Base64Url.IsValid(text))
        {
            return false;
        }

        bytes = Base64Url.DecodeFromChars(text);
        return true;
    }

    private static AccessTokenClaims? ReadPayload(byte[] payload)
    {
        try
        {
            using var json = JsonDocument.Parse(payload);
            var root = json.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("v", out var version) || version.ValueKind != JsonValueKind.Number ||
                !version.TryGetInt32(out var v) || v != PayloadVersion ||
                !TryGetString(root, "sub", out var sub) || !TryGetString(root, "sid", out var sid) ||
                !TryGetSeconds(root, "iat", out var iat) || !TryGetSeconds(root, "exp", out var exp) ||
                !root.TryGetProperty("roles", out var rolesElement) || rolesElement.ValueKind != JsonValueKind.Array)
            {
                return null;
            }

            var roles = new List<string>();
            foreach (var role in rolesElement.EnumerateArray())
            {
                if (role.ValueKind != JsonValueKind.String)
                {
                    return null;
                }

                roles.Add(role.GetString()!);
            }

            return new AccessTokenClaims(sub, sid, roles, iat, exp);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static bool TryGetString(JsonElement root, string name, out string value)
    {
        value = "";
        if (!root.TryGetProperty(name, out var element) || element.ValueKind != JsonValueKind.String)
        {
            return false;
        }

        value = element.GetString()!;
        return value.Length > 0;
    }

    private static bool TryGetSeconds(JsonElement root, string name, out DateTimeOffset value)
    {
        value = default;
        if (!root.TryGetProperty(name, out var element) || element.ValueKind != JsonValueKind.Number ||
            !element.TryGetInt64(out var seconds) || seconds < 0 || seconds > 253_402_300_799)
        {
            return false;
        }

        value = DateTimeOffset.FromUnixTimeSeconds(seconds);
        return true;
    }
}
