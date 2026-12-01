using System.Text;
using System.Text.Json;
using MessagePack;
using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Realtime;

/// <summary>How a Realtime Connection encodes its messages, chosen by the WebSocket subprotocol (§4.2).</summary>
internal enum RealtimeEncoding
{
    /// <summary><c>toyart-msgpack</c>: binary frames, the generated MessagePack envelope.</summary>
    MessagePack,

    /// <summary><c>toyart-json</c>: text frames, the generated JSON debug form.</summary>
    Json,
}

/// <summary>
/// Encodes and decodes realtime messages with the generated codecs (<c>ProtocolCodec</c>,
/// <c>ProtocolJson</c>) under the server's decode limits (SEC-03). Every decode problem, including a
/// message the server must not receive (a <c>toClient</c> message), is a <see cref="ProtocolMessageException"/>.
/// </summary>
internal static class RealtimeCodec
{
    /// <summary>The binary subprotocol.</summary>
    public const string MessagePackSubprotocol = "toyart-msgpack";

    /// <summary>The JSON debug subprotocol.</summary>
    public const string JsonSubprotocol = "toyart-json";

    /// <summary>The encoding of a subprotocol name, or null when it is not one of ours.</summary>
    /// <param name="subprotocol">An offered subprotocol.</param>
    /// <returns>The encoding, or null.</returns>
    public static RealtimeEncoding? EncodingOf(string? subprotocol) => subprotocol switch
    {
        MessagePackSubprotocol => RealtimeEncoding.MessagePack,
        JsonSubprotocol => RealtimeEncoding.Json,
        _ => null,
    };

    /// <summary>Decodes one client message and checks it is a <c>toServer</c> message.</summary>
    /// <param name="encoding">The connection's encoding.</param>
    /// <param name="bytes">The whole message (already within the byte limit).</param>
    /// <param name="limits">The byte and depth limits.</param>
    /// <returns>The message.</returns>
    /// <exception cref="ProtocolMessageException">Malformed, too deep, invalid or not a <c>toServer</c> message.</exception>
    public static IProtocolMessage Decode(RealtimeEncoding encoding, ReadOnlyMemory<byte> bytes, ProtocolLimits limits)
    {
        ArgumentNullException.ThrowIfNull(limits);
        IProtocolMessage message;
        try
        {
            message = encoding == RealtimeEncoding.MessagePack
                ? ProtocolCodec.Decode(bytes, limits)
                : ProtocolJson.Read(Encoding.UTF8.GetString(bytes.Span), limits);
        }
        catch (ProtocolMessageException)
        {
            throw;
        }
        catch (Exception exception) when (exception is MessagePackSerializationException or JsonException or DecoderFallbackException or FormatException or InvalidOperationException)
        {
            throw new ProtocolMessageException("", "malformed message: " + exception.Message, exception);
        }

        if (ProtocolInfo.DirectionOf(message.MessageId) != ProtocolDirection.ToServer)
        {
            throw new ProtocolMessageException(ProtocolInfo.NameOf(message.MessageId) ?? "", "a toClient message may not be sent to the server");
        }

        return message;
    }

    /// <summary>Encodes a server message for the connection's encoding.</summary>
    /// <param name="encoding">The connection's encoding.</param>
    /// <param name="message">The message.</param>
    /// <returns>The frame payload (UTF-8 text for JSON).</returns>
    /// <exception cref="ProtocolMessageException">The server built an invalid message.</exception>
    public static byte[] Encode(RealtimeEncoding encoding, IProtocolMessage message) =>
        encoding == RealtimeEncoding.MessagePack
            ? ProtocolCodec.Encode(message)
            : Encoding.UTF8.GetBytes(ProtocolJson.Write(message));
}
