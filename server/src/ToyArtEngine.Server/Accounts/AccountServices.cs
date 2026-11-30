using Microsoft.Extensions.DependencyInjection;

namespace ToyArtEngine.Server.Accounts;

/// <summary>Registers the Account services. Called by AddToyArtEngine.</summary>
internal static class AccountServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
        engine.Services.AddSingleton<IAccountDirectory, AccountDirectory>();
    }
}
