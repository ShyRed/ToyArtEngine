using System.Diagnostics.CodeAnalysis;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace ToyArtEngine.Server.Gameplay;

/// <summary>
/// Registers a Game's protocol, Rule Handlers, Entity message handlers, data tables, item catalog,
/// Room hooks (M10 contract §8.2) and buildable Prefabs and build rules (M16 §18.4). Registrations are stored in the engine's gameplay registry;
/// <c>MapToyArtEngine</c> validates them at startup (TAE8925).
/// </summary>
public static class ToyArtGameplayExtensions
{
    /// <summary>
    /// Registers a Game protocol (its generated <c>GameProtocol.Instance</c>), including its Critical
    /// Data types (<see cref="IGameProtocol.RegisterCriticalData"/>, M12 §3.3).
    /// </summary>
    /// <param name="builder">The engine builder.</param>
    /// <param name="protocol">The protocol.</param>
    /// <returns>The builder, for chaining.</returns>
    public static ToyArtEngineBuilder AddGameProtocol(this ToyArtEngineBuilder builder, IGameProtocol protocol)
    {
        ArgumentNullException.ThrowIfNull(builder);
        ArgumentNullException.ThrowIfNull(protocol);
        protocol.RegisterCriticalData();
        GameplayRegistry.Of(builder).Protocols.Add(protocol);
        return builder;
    }

    /// <summary>Registers the Rule Handler of one Game Action (a DI singleton unless registered otherwise).</summary>
    /// <typeparam name="TRequest">The request type.</typeparam>
    /// <typeparam name="TResult">The result type.</typeparam>
    /// <typeparam name="THandler">The handler type.</typeparam>
    /// <param name="builder">The engine builder.</param>
    /// <param name="action">The action's descriptor.</param>
    /// <param name="configure">Changes the engine's checks (cooldown, rate, placed character).</param>
    /// <returns>The builder, for chaining.</returns>
    public static ToyArtEngineBuilder AddGameActionHandler<TRequest, TResult, [DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicConstructors)] THandler>(
        this ToyArtEngineBuilder builder, GameActionDescriptor<TRequest, TResult> action, Action<GameActionOptions>? configure = null)
        where THandler : class, IGameActionHandler<TRequest, TResult>
    {
        ArgumentNullException.ThrowIfNull(builder);
        ArgumentNullException.ThrowIfNull(action);
        var options = new GameActionOptions();
        configure?.Invoke(options);
        builder.Services.TryAddSingleton<THandler>();
        GameplayRegistry.Of(builder).Actions.Add(new GameActionRegistration<TRequest, TResult, THandler>(action, options));
        return builder;
    }

    /// <summary>Registers the handler of one Entity message tag (a DI singleton unless registered otherwise).</summary>
    /// <typeparam name="T">The payload type.</typeparam>
    /// <typeparam name="THandler">The handler type.</typeparam>
    /// <param name="builder">The engine builder.</param>
    /// <param name="message">The message's descriptor.</param>
    /// <returns>The builder, for chaining.</returns>
    public static ToyArtEngineBuilder AddEntityMessageHandler<T, [DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicConstructors)] THandler>(
        this ToyArtEngineBuilder builder, EntityMessageDescriptor<T> message)
        where THandler : class, IEntityMessageHandler<T>
    {
        ArgumentNullException.ThrowIfNull(builder);
        ArgumentNullException.ThrowIfNull(message);
        builder.Services.TryAddSingleton<THandler>();
        GameplayRegistry.Of(builder).EntityMessages.Add(new EntityMessageRegistration<T, THandler>(message));
        return builder;
    }

    /// <summary>Registers a data table: loaded at startup through the Project content (TAE8925 when missing or invalid).</summary>
    /// <typeparam name="TRow">The row type.</typeparam>
    /// <param name="builder">The engine builder.</param>
    /// <param name="table">The table's descriptor.</param>
    /// <returns>The builder, for chaining.</returns>
    public static ToyArtEngineBuilder AddDataTable<TRow>(this ToyArtEngineBuilder builder, DataTableDescriptor<TRow> table)
    {
        ArgumentNullException.ThrowIfNull(builder);
        ArgumentNullException.ThrowIfNull(table);
        GameplayRegistry.Of(builder).Tables.Add(new DataTableRegistration<TRow>(table));
        return builder;
    }

    /// <summary>Replaces the default item catalog (every id exists, <c>Inventory:DefaultMaxStack</c>).</summary>
    /// <typeparam name="TCatalog">The catalog type (a DI singleton).</typeparam>
    /// <param name="builder">The engine builder.</param>
    /// <returns>The builder, for chaining.</returns>
    public static ToyArtEngineBuilder AddItemCatalog<[DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicConstructors)] TCatalog>(this ToyArtEngineBuilder builder)
        where TCatalog : class, IItemCatalog
    {
        ArgumentNullException.ThrowIfNull(builder);
        builder.Services.Replace(ServiceDescriptor.Singleton<IItemCatalog, TCatalog>());
        return builder;
    }

    /// <summary>
    /// Registers a Prefab Players may build with the built-in <c>BuildPlace</c> (M16 §18.3), and its
    /// cost: checked, charged on placing and refunded on removal by the default build rules.
    /// Registering a Prefab again replaces its cost.
    /// </summary>
    /// <param name="builder">The engine builder.</param>
    /// <param name="prefab">The Prefab's Asset ID (<c>prefab.&lt;name&gt;</c>).</param>
    /// <param name="cost">Items and counts (each count ≥ 1); none = free.</param>
    /// <returns>The builder, for chaining.</returns>
    public static ToyArtEngineBuilder AddBuildable(this ToyArtEngineBuilder builder, string prefab, params (string ItemId, int Count)[] cost)
    {
        ArgumentNullException.ThrowIfNull(builder);
        ArgumentException.ThrowIfNullOrEmpty(prefab);
        ArgumentNullException.ThrowIfNull(cost);
        foreach (var (itemId, count) in cost)
        {
            ArgumentException.ThrowIfNullOrEmpty(itemId, nameof(cost));
            ArgumentOutOfRangeException.ThrowIfLessThan(count, 1, nameof(cost));
        }

        GameplayRegistry.Of(builder).Buildables[prefab] = [.. cost];
        return builder;
    }

    /// <summary>
    /// Replaces the default build rules (the <c>AddBuildable</c> costs) with the Game's own
    /// (a DI singleton): cost checks, charges and refunds of <c>BuildPlace</c>, <c>BuildRemove</c>,
    /// <c>EditKitPiece</c> and <c>EditTerrain</c> (M16 §18.4).
    /// </summary>
    /// <typeparam name="TRules">The rules type.</typeparam>
    /// <param name="builder">The engine builder.</param>
    /// <returns>The builder, for chaining.</returns>
    public static ToyArtEngineBuilder AddBuildRules<[DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicConstructors)] TRules>(this ToyArtEngineBuilder builder)
        where TRules : class, IBuildRules
    {
        ArgumentNullException.ThrowIfNull(builder);
        builder.Services.Replace(ServiceDescriptor.Singleton<IBuildRules, TRules>());
        return builder;
    }

    /// <summary>Adds Room lifecycle hooks (any number; DI singletons).</summary>
    /// <typeparam name="THooks">The hooks type.</typeparam>
    /// <param name="builder">The engine builder.</param>
    /// <returns>The builder, for chaining.</returns>
    public static ToyArtEngineBuilder AddRoomHooks<[DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicConstructors)] THooks>(this ToyArtEngineBuilder builder)
        where THooks : class, IRoomHooks
    {
        ArgumentNullException.ThrowIfNull(builder);
        builder.Services.AddSingleton<IRoomHooks, THooks>();
        return builder;
    }
}
