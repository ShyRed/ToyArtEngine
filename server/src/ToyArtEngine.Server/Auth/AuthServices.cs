namespace ToyArtEngine.Server.Auth;

/// <summary>Registers the auth services (authentication scheme, policies, providers, tokens). Called by AddToyArtEngine.</summary>
internal static class AuthServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
    }
}
