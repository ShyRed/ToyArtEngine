using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Generation.Critical.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// What a Room runs until it closes (M13 contract §11.6, SRV-32): the Level as read when the Room
/// started and the resolved Level Recipe, with their revisions. Every generation of the Room uses the
/// pinned Recipe; new Rooms read the latest content.
/// </summary>
/// <param name="Level">The Level as read at start.</param>
/// <param name="Recipe">The resolved Level Recipe; null when the Level names none or it could not be read (generation then reports the error).</param>
/// <param name="LevelRevision">The Level document's revision ("" for a code Level).</param>
/// <param name="RecipeRevision">A hash of the Recipe's critical steps ("" without a Recipe).</param>
internal sealed record ContentPin(LevelInfo Level, CriticalRecipe? Recipe, string LevelRevision, string RecipeRevision);

/// <summary>The Room's content pin (M13 §11.6).</summary>
internal sealed partial class Room
{
    private volatile ContentPin? _pin;

    /// <summary>The content the Room pinned at start; null before <see cref="Start"/>.</summary>
    internal ContentPin? Pin
    {
        get => _pin;
        private set => _pin = value;
    }

    /// <summary>
    /// Reads the Level Recipe <paramref name="info"/> names and pins it with the Level (off the Room
    /// thread, at start). A Recipe that cannot be read is not pinned: generation reports why (TAE8944).
    /// </summary>
    private ContentPin CapturePin(LevelInfo info)
    {
        CriticalRecipe? recipe = null;
        if (info.Recipe is { } setting && Services.Provider.GetService<ICriticalRecipeSource>() is { } recipes)
        {
            try
            {
                recipes.TryGet(setting.Name, out recipe);
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                recipe = null; // A content read failure: generation reads (and reports) it again.
            }
        }

        var pin = new ContentPin(info, recipe, info.DocumentRevision, RevisionOf(recipe));
        OpenWorldLog.ContentPinned(_logger, Id, info.Key, pin.LevelRevision, info.Recipe?.Name ?? "", pin.RecipeRevision);
        return pin;
    }

    /// <summary>The empty Game World an Open World Room starts with: its Chunks load one by one (§11.2).</summary>
    private static (GameWorldData? World, bool Failed) OpenWorldStartWorld(string worldId) =>
        (worldId.Length == 0 ? null : GameWorldData.Empty(worldId), false);

    /// <summary>A short hash of a Recipe's critical steps (id, Generator, version, params).</summary>
    private static string RevisionOf(CriticalRecipe? recipe)
    {
        if (recipe is null)
        {
            return "";
        }

        var text = new StringBuilder(recipe.Name);
        foreach (var step in recipe.CriticalSteps)
        {
            text.Append('\n').Append(step.Id).Append('|').Append(step.Generator).Append('|')
                .Append(step.GeneratorVersion.ToString(CultureInfo.InvariantCulture)).Append('|').Append(step.Params.GetRawText());
        }

        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(text.ToString())))[..16];
    }
}
