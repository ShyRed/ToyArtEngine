namespace ToyArtEngine.Server.World;

/// <summary>
/// A Level's <c>settings.recipe</c> as the server reads it (M12 contract §5.2): the Level Recipe's
/// name, its world seed and the Level's overrides.
/// </summary>
/// <param name="Name">The Recipe name (<c>&lt;kind&gt;.&lt;name&gt;</c>).</param>
/// <param name="Seed">The world seed (uint32).</param>
/// <param name="Overrides">Override key (<c>&lt;stepId&gt;.&lt;param&gt;</c>) → the value as canonical JSON text.</param>
internal sealed record LevelRecipe(string Name, uint Seed, IReadOnlyDictionary<string, string> Overrides);
