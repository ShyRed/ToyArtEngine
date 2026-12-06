using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Gameplay;

/// <summary>
/// Everything a Game registered through <see cref="ToyArtGameplayExtensions"/>: protocols, Game
/// Action handlers, Entity message handlers and data tables. One instance per host, a DI singleton
/// created by <c>GameplayServices.Add</c>; read by startup validation and the Room's action dispatch.
/// </summary>
internal sealed class GameplayRegistry
{
    /// <summary>Registered Game protocols in registration order.</summary>
    public List<IGameProtocol> Protocols { get; } = [];

    /// <summary>Registered Game Action handlers (duplicates are kept so validation can report them).</summary>
    public List<GameActionRegistration> Actions { get; } = [];

    /// <summary>Registered Entity message handlers.</summary>
    public List<EntityMessageRegistration> EntityMessages { get; } = [];

    /// <summary>Registered data tables.</summary>
    public List<DataTableRegistration> Tables { get; } = [];

    /// <summary>Prefabs registered with <c>AddBuildable</c> (M16 §18.3) and their cost, by Prefab Asset ID.</summary>
    public Dictionary<string, IReadOnlyList<(string ItemId, int Count)>> Buildables { get; } = new(StringComparer.Ordinal);

    /// <summary>The registry of <paramref name="builder"/>'s services (added by <c>GameplayServices.Add</c>).</summary>
    /// <param name="builder">The engine builder.</param>
    /// <returns>The registry.</returns>
    public static GameplayRegistry Of(ToyArtEngineBuilder builder)
    {
        var descriptor = builder.Services.LastOrDefault(d => d.ServiceType == typeof(GameplayRegistry) && d.ImplementationInstance is GameplayRegistry);
        if (descriptor?.ImplementationInstance is GameplayRegistry registry)
        {
            return registry;
        }

        var created = new GameplayRegistry();
        builder.Services.AddSingleton(created);
        return created;
    }
}

/// <summary>The raw outcome of a Game Action: the encoded result or the error.</summary>
/// <param name="Ok">True for a result.</param>
/// <param name="Payload">The encoded result (empty for an error).</param>
/// <param name="Error">The error when not <paramref name="Ok"/>.</param>
internal sealed record GameActionRawOutcome(bool Ok, byte[] Payload, GameError? Error);

/// <summary>One registered Game Action handler, without its generic types.</summary>
internal abstract class GameActionRegistration
{
    /// <summary>The action's tag.</summary>
    public abstract int Tag { get; }

    /// <summary>The action's name.</summary>
    public abstract string Name { get; }

    /// <summary>The engine's checks.</summary>
    public abstract GameActionOptions Options { get; }

    /// <summary>The handler type (logs and validation).</summary>
    public abstract Type HandlerType { get; }

    /// <summary>
    /// Decodes the request (throws <see cref="ProtocolMessageException"/> for a malformed payload),
    /// resolves the handler from <paramref name="services"/>, runs it and encodes its result.
    /// </summary>
    /// <param name="services">The Room's service scope.</param>
    /// <param name="context">The call's context.</param>
    /// <param name="payload">The request payload bytes.</param>
    /// <param name="maxDepth">The decode depth limit.</param>
    /// <returns>The outcome.</returns>
    public abstract ValueTask<GameActionRawOutcome> RunAsync(IServiceProvider services, GameActionContext context, ReadOnlyMemory<byte> payload, int maxDepth);
}

/// <summary>A typed Game Action handler registration.</summary>
/// <typeparam name="TRequest">The request type.</typeparam>
/// <typeparam name="TResult">The result type.</typeparam>
/// <typeparam name="THandler">The handler type.</typeparam>
internal sealed class GameActionRegistration<TRequest, TResult, THandler>(GameActionDescriptor<TRequest, TResult> action, GameActionOptions options) : GameActionRegistration
    where THandler : class, IGameActionHandler<TRequest, TResult>
{
    /// <summary>The descriptor.</summary>
    public GameActionDescriptor<TRequest, TResult> Action { get; } = action;

    /// <inheritdoc/>
    public override int Tag => Action.Tag;

    /// <inheritdoc/>
    public override string Name => Action.Name;

    /// <inheritdoc/>
    public override GameActionOptions Options { get; } = options;

    /// <inheritdoc/>
    public override Type HandlerType => typeof(THandler);

    /// <inheritdoc/>
    public override async ValueTask<GameActionRawOutcome> RunAsync(IServiceProvider services, GameActionContext context, ReadOnlyMemory<byte> payload, int maxDepth)
    {
        var request = Action.Request.Decode(payload, maxDepth);
        var handler = services.GetRequiredService<THandler>();
        var outcome = await handler.HandleAsync(context, request).ConfigureAwait(true);
        return outcome.Ok
            ? new GameActionRawOutcome(true, Action.Result.Encode(outcome.Result!), null)
            : new GameActionRawOutcome(false, [], outcome.Error);
    }
}

/// <summary>One registered Entity message handler, without its generic types.</summary>
internal abstract class EntityMessageRegistration
{
    /// <summary>The message's tag.</summary>
    public abstract int Tag { get; }

    /// <summary>The message's name.</summary>
    public abstract string Name { get; }

    /// <summary>Decodes the payload (throws <see cref="ProtocolMessageException"/> when malformed) and runs the handler.</summary>
    /// <param name="services">The Room's service scope.</param>
    /// <param name="context">The message's context.</param>
    /// <param name="payload">The payload bytes.</param>
    /// <param name="maxDepth">The decode depth limit.</param>
    /// <returns>The handler's verdict.</returns>
    public abstract EntityMessageVerdict Handle(IServiceProvider services, EntityMessageContext context, ReadOnlyMemory<byte> payload, int maxDepth);
}

/// <summary>A typed Entity message handler registration.</summary>
/// <typeparam name="T">The payload type.</typeparam>
/// <typeparam name="THandler">The handler type.</typeparam>
internal sealed class EntityMessageRegistration<T, THandler>(EntityMessageDescriptor<T> message) : EntityMessageRegistration
    where THandler : class, IEntityMessageHandler<T>
{
    /// <summary>The descriptor.</summary>
    public EntityMessageDescriptor<T> Message { get; } = message;

    /// <inheritdoc/>
    public override int Tag => Message.Tag;

    /// <inheritdoc/>
    public override string Name => Message.Name;

    /// <inheritdoc/>
    public override EntityMessageVerdict Handle(IServiceProvider services, EntityMessageContext context, ReadOnlyMemory<byte> payload, int maxDepth) =>
        services.GetRequiredService<THandler>().Handle(context, Message.Payload.Decode(payload, maxDepth));
}

/// <summary>One registered data table, without its row type.</summary>
internal abstract class DataTableRegistration
{
    /// <summary>The table's name.</summary>
    public abstract string Name { get; }

    /// <summary>The table's Asset ID.</summary>
    public abstract string AssetId { get; }

    /// <summary>
    /// Parses the table document (<c>{ "type": "table", …, "rows": [ … ] }</c>) into rows by key.
    /// Throws <see cref="ProtocolMessageException"/> naming the row index and field
    /// (<c>rows[3].maxStack</c>), or a duplicate key.
    /// </summary>
    /// <param name="utf8Json">The document's UTF-8 JSON.</param>
    /// <returns>The rows by key, boxed (an <c>IReadOnlyDictionary&lt;string, TRow&gt;</c>).</returns>
    public abstract object Parse(ReadOnlySpan<byte> utf8Json);
}

/// <summary>A typed data table registration.</summary>
/// <typeparam name="TRow">The row type.</typeparam>
internal sealed class DataTableRegistration<TRow>(DataTableDescriptor<TRow> table) : DataTableRegistration
{
    /// <summary>The descriptor.</summary>
    public DataTableDescriptor<TRow> Table { get; } = table;

    /// <inheritdoc/>
    public override string Name => Table.Name;

    /// <inheritdoc/>
    public override string AssetId => Table.AssetId;

    /// <inheritdoc/>
    public override object Parse(ReadOnlySpan<byte> utf8Json) => ParseRows(utf8Json);

    /// <summary>The typed rows of <see cref="Parse"/>.</summary>
    /// <param name="utf8Json">The document's UTF-8 JSON.</param>
    /// <returns>The rows by key.</returns>
    public IReadOnlyDictionary<string, TRow> ParseRows(ReadOnlySpan<byte> utf8Json)
    {
        var rows = new Dictionary<string, TRow>(StringComparer.Ordinal);
        var reader = new Utf8JsonReader(utf8Json, new JsonReaderOptions { MaxDepth = 64 });
        var found = false;
        try
        {
            if (!reader.Read())
            {
                throw new ProtocolMessageException("", "empty document");
            }

            GamePayloadRuntime.JsonStartObject(ref reader);
            while (GamePayloadRuntime.JsonNextProperty(ref reader, out var name))
            {
                if (name != "rows")
                {
                    reader.Skip();
                    continue;
                }

                found = true;
                GamePayloadRuntime.JsonStartArray(ref reader);
                while (GamePayloadRuntime.JsonNextItem(ref reader, int.MaxValue, rows.Count))
                {
                    var index = rows.Count;
                    TRow row;
                    try
                    {
                        row = Table.ReadRow(ref reader);
                    }
                    catch (ProtocolMessageException exception)
                    {
                        throw GamePayloadRuntime.Within(GamePayloadRuntime.Within(exception, index), "rows");
                    }

                    var key = Table.KeyOf(row);
                    if (!rows.TryAdd(key, row))
                    {
                        throw GamePayloadRuntime.Within(GamePayloadRuntime.Within(new ProtocolMessageException(Table.KeyField, $"duplicate key \"{key}\""), index), "rows");
                    }
                }
            }
        }
        catch (JsonException exception)
        {
            throw new ProtocolMessageException("", "not valid JSON: " + exception.Message, exception);
        }

        return found ? rows : throw new ProtocolMessageException("rows", "the document has no rows array");
    }
}
