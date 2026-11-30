using Microsoft.Extensions.DependencyInjection;

namespace ToyArtEngine.Server.Assets;

/// <summary>Registers the upload validation and blob services. Called by AddToyArtEngine.</summary>
internal static class AssetServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
        engine.Services.AddSingleton<BlobStore>();
        engine.Services.AddSingleton<ContentUploadWriter>();
    }
}
