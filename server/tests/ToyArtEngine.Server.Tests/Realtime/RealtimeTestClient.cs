using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.TestHost;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Tests.Hosting;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>
/// A TestServer WebSocket client of <c>/ws</c> that speaks the generated protocol: send messages,
/// wait for a message type (skipping others), observe the close status.
/// </summary>
internal sealed class RealtimeTestClient : IAsyncDisposable
{
    /// <summary>How long a test waits for one expected message.</summary>
    public static readonly TimeSpan DefaultTimeout = TimeSpan.FromSeconds(10);

    private static readonly ProtocolLimits ClientLimits = new(16 * 1024 * 1024, 64);
    private readonly byte[] _buffer = new byte[1024 * 1024];

    private RealtimeTestClient(WebSocket socket, bool json)
    {
        Socket = socket;
        Json = json;
    }

    /// <summary>The socket.</summary>
    public WebSocket Socket { get; }

    /// <summary>True on <c>toyart-json</c>.</summary>
    public bool Json { get; }

    /// <summary>Every message received so far.</summary>
    public List<IProtocolMessage> Received { get; } = [];

    /// <summary>The close status once the server closed.</summary>
    public WebSocketCloseStatus? CloseStatus { get; private set; }

    /// <summary>Opens <c>/ws</c> on <paramref name="server"/>.</summary>
    public static async Task<RealtimeTestClient> ConnectAsync(
        Microsoft.AspNetCore.TestHost.TestServer server, string subprotocol = "toyart-msgpack", string? origin = null)
    {
        var client = server.CreateWebSocketClient();
        client.SubProtocols.Add(subprotocol);
        if (origin is not null)
        {
            client.ConfigureRequest = request => request.Headers.Origin = origin;
        }

        var socket = await client.ConnectAsync(new Uri("wss://localhost/ws"), CancellationToken.None).ConfigureAwait(false);
        return new RealtimeTestClient(socket, subprotocol == "toyart-json");
    }

    /// <summary>A new guest's Access Token.</summary>
    public static async Task<string> GuestTokenAsync(EngineApp app, bool persistent = true)
    {
        using var http = app.CreateClient();
        using var response = await http.PostAsJsonAsync(new Uri("/api/auth/guest", UriKind.Relative), new Dictionary<string, object?> { ["persistent"] = persistent })
            .ConfigureAwait(false);
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync().ConfigureAwait(false));
        return json.RootElement.GetProperty("accessToken").GetString()!;
    }

    /// <summary>Connects, signs in as a new guest and completes the handshake.</summary>
    public static async Task<(RealtimeTestClient Client, Welcome Welcome)> ConnectGuestAsync(EngineApp app)
    {
        var token = await GuestTokenAsync(app).ConfigureAwait(false);
        var client = await ConnectAsync(app.Server).ConfigureAwait(false);
        var welcome = await client.HelloAsync(token).ConfigureAwait(false);
        return (client, welcome);
    }

    /// <summary>A Hello of the current protocol version.</summary>
    public static Hello Hello(string accessToken, string resumeToken = "", int protocolVersion = ProtocolInfo.Version, string? engineVersion = null) => new()
    {
        ProtocolVersion = protocolVersion,
        SchemaHash = ProtocolInfo.SchemaHash,
        EngineVersion = engineVersion ?? ToyArtEngine.Server.EngineVersion.Current,
        AccessToken = accessToken,
        ResumeToken = resumeToken,
        ClientTimeMs = 1,
    };

    /// <summary>Sends Hello and waits for Welcome.</summary>
    public async Task<Welcome> HelloAsync(string accessToken, string resumeToken = "")
    {
        await SendAsync(Hello(accessToken, resumeToken)).ConfigureAwait(false);
        return await ExpectAsync<Welcome>().ConfigureAwait(false);
    }

    /// <summary>Quick joins <paramref name="level"/> and waits for RoomJoined.</summary>
    public async Task<RoomJoined> QuickJoinAsync(string level = "level.test", params string[] components)
    {
        await SendAsync(new QuickJoin { RequestId = 1, Level = level, Components = components }).ConfigureAwait(false);
        return await ExpectAsync<RoomJoined>().ConfigureAwait(false);
    }

    /// <summary>Encodes and sends a message (any direction, so tests can send what the server must refuse).</summary>
    public Task SendAsync(IProtocolMessage message)
    {
        if (Json)
        {
            return SendRawAsync(Encoding.UTF8.GetBytes(ProtocolJson.Write(message)), WebSocketMessageType.Text);
        }

        return SendRawAsync(ProtocolCodec.Encode(message), WebSocketMessageType.Binary);
    }

    /// <summary>Sends raw bytes as one message.</summary>
    public Task SendRawAsync(byte[] bytes, WebSocketMessageType type = WebSocketMessageType.Binary) =>
        Socket.SendAsync(bytes, type, endOfMessage: true, CancellationToken.None);

    /// <summary>The next message, or null once the server closed.</summary>
    public async Task<IProtocolMessage?> ReceiveAsync(TimeSpan? timeout = null)
    {
        using var cancel = new CancellationTokenSource(timeout ?? DefaultTimeout);
        var count = 0;
        while (true)
        {
            var result = await Socket.ReceiveAsync(_buffer.AsMemory(count), cancel.Token).ConfigureAwait(false);
            if (result.MessageType == WebSocketMessageType.Close)
            {
                CloseStatus = Socket.CloseStatus;
                if (Socket.State == WebSocketState.CloseReceived)
                {
                    await Socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, CancellationToken.None).ConfigureAwait(false);
                }

                return null;
            }

            count += result.Count;
            if (!result.EndOfMessage)
            {
                continue;
            }

            var message = Json
                ? ProtocolJson.Read(Encoding.UTF8.GetString(_buffer, 0, count), ClientLimits)
                : ProtocolCodec.Decode(_buffer.AsMemory(0, count), ClientLimits);
            Received.Add(message);
            return message;
        }
    }

    /// <summary>Waits for the next <typeparamref name="T"/> that matches <paramref name="match"/>, skipping other messages.</summary>
    public async Task<T> ExpectAsync<T>(Func<T, bool>? match = null, TimeSpan? timeout = null)
        where T : class, IProtocolMessage
    {
        var deadline = DateTime.UtcNow + (timeout ?? DefaultTimeout);
        while (true)
        {
            var left = deadline - DateTime.UtcNow;
            if (left <= TimeSpan.Zero)
            {
                throw new TimeoutException($"No {typeof(T).Name} arrived.");
            }

            var message = await ReceiveAsync(left).ConfigureAwait(false)
                ?? throw new InvalidOperationException($"The server closed ({CloseStatus}) before a {typeof(T).Name} arrived; got {Describe()}.");
            if (message is T typed && (match is null || match(typed)))
            {
                return typed;
            }
        }
    }

    /// <summary>Reads until the server closes; returns the close status.</summary>
    public async Task<WebSocketCloseStatus?> WaitForCloseAsync(TimeSpan? timeout = null)
    {
        var deadline = DateTime.UtcNow + (timeout ?? DefaultTimeout);
        while (DateTime.UtcNow < deadline)
        {
            if (await ReceiveAsync(deadline - DateTime.UtcNow).ConfigureAwait(false) is null)
            {
                return CloseStatus;
            }
        }

        throw new TimeoutException("The server did not close.");
    }

    /// <summary>The names of the received messages, for failure messages.</summary>
    public string Describe() => string.Join(", ", Received.Select(message => ProtocolInfo.NameOf(message.MessageId)));

    /// <inheritdoc/>
    public ValueTask DisposeAsync()
    {
        Socket.Abort();
        Socket.Dispose();
        return ValueTask.CompletedTask;
    }
}
