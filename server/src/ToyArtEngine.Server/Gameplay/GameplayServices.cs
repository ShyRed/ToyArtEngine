using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

namespace ToyArtEngine.Server.Gameplay;

/// <summary>
/// Registers the gameplay services: the registry of Game registrations, the default item catalog and
/// the shared data tables (loaded by <see cref="Validate"/>). Called by AddToyArtEngine.
/// </summary>
internal static class GameplayServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
        GameplayRegistry.Of(engine);
        engine.Services.TryAddSingleton<IItemCatalog, DefaultItemCatalog>();
        engine.Services.TryAddSingleton<Internal.GameTables>();
    }

    /// <summary>
    /// The startup validation of §8.2 (MapToyArtEngine, after migrations so database mode can read
    /// documents): handlers, tags and data tables; the tables are loaded for every Room.
    /// </summary>
    /// <param name="services">The application's services.</param>
    /// <exception cref="Diagnostics.ToyArtException">TAE8925 listing every problem: the host does not start.</exception>
    public static void Validate(IServiceProvider services)
    {
        ArgumentNullException.ThrowIfNull(services);
        Internal.GameplayStartup.Validate(
            services.GetRequiredService<GameplayRegistry>(), services.GetService<Internal.IContentDocuments>(), services.GetRequiredService<Internal.GameTables>());
    }
}

/// <summary>
/// The default item catalog (M10 contract §9): every non-empty id of at most 64 characters exists,
/// with a max stack of <c>Inventory:DefaultMaxStack</c>.
/// </summary>
/// <param name="options">The engine options.</param>
internal sealed class DefaultItemCatalog(IOptions<ToyArtOptions> options) : IItemCatalog
{
    /// <summary>The longest item id (the <c>InventorySlot.itemId</c> limit).</summary>
    public const int MaxItemIdLength = 64;

    private readonly int _maxStack = options.Value.Inventory.DefaultMaxStack;

    /// <inheritdoc/>
    public bool Exists(string itemId) => !string.IsNullOrEmpty(itemId) && itemId.Length <= MaxItemIdLength;

    /// <inheritdoc/>
    public int MaxStack(string itemId) => _maxStack;
}
