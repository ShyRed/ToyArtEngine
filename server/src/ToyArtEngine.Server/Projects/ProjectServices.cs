namespace ToyArtEngine.Server.Projects;

/// <summary>Registers the Project Document stores. Called by AddToyArtEngine.</summary>
internal static class ProjectServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
    }
}
