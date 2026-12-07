namespace ToyArtEngine.Server.Gameplay.Internal.Kit;

/// <summary>
/// The default <see cref="IBuildRules"/> (M16 contract §18.4): the cost a Prefab was registered with
/// (<c>AddBuildable</c>) is checked against the inventory (TAE8934) and removed after a build; a
/// removal needs nothing and adds back exactly the cost recorded when the build was charged
/// (<see cref="BuildContext.Charged"/>). Kit Pieces and terrain cost nothing unless a Game prices
/// their <c>kitPiece:</c> or <c>terrain:</c> keys.
/// </summary>
/// <param name="registry">The Game's registrations (the buildable Prefabs and their costs).</param>
internal sealed class CostBuildRules(GameplayRegistry registry) : IBuildRules
{
    /// <inheritdoc/>
    public ValueTask<GameError?> CheckAsync(BuildContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (context.Removing)
        {
            return ValueTask.FromResult<GameError?>(null); // A removal costs nothing.
        }

        foreach (var (itemId, count) in CostOf(context))
        {
            if (context.Player.Inventory.Count(itemId) < count)
            {
                return ValueTask.FromResult<GameError?>(EngineGameErrors.NotEnough.With("item", itemId));
            }
        }

        return ValueTask.FromResult<GameError?>(null);
    }

    /// <inheritdoc/>
    public void Charge(BuildContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        foreach (var (itemId, count) in CostOf(context))
        {
            context.Player.Inventory.Remove(itemId, count);
        }
    }

    /// <inheritdoc/>
    public void Refund(BuildContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        foreach (var (itemId, count) in context.Charged ?? [])
        {
            context.Player.Inventory.Add(itemId, count);
        }
    }

    private IReadOnlyList<(string ItemId, int Count)> CostOf(BuildContext context) =>
        registry.Buildables.TryGetValue(context.What, out var cost) ? cost : [];
}

/// <summary>Shared pieces of the build actions (M16 contract §18.3): the range check, rotations and the <see cref="BuildContext.What"/> of edits.</summary>
internal static class BuildChecks
{
    /// <summary>
    /// True when <paramref name="position"/> is within <c>Gameplay:BuildRange</c> of the Player
    /// Character (always when the range is 0); false while the Character is unplaced.
    /// </summary>
    /// <param name="settings">The Room's kit settings.</param>
    /// <param name="player">The building Player.</param>
    /// <param name="position">The build position in metres.</param>
    /// <param name="horizontal">Measure in the xz plane only (terrain brushes, whose y is ignored).</param>
    /// <returns>Whether it is in range.</returns>
    public static bool InRange(KitSettings settings, IRoomPlayer player, Vector3d position, bool horizontal = false)
    {
        ArgumentNullException.ThrowIfNull(settings);
        ArgumentNullException.ThrowIfNull(player);
        if (settings.BuildRangeM <= 0)
        {
            return true;
        }

        if (player.CharacterPosition is not { } character)
        {
            return false;
        }

        var target = horizontal ? position with { Y = character.Y } : position;
        return character.DistanceTo(target) <= settings.BuildRangeM;
    }

    /// <summary>A rotation of <paramref name="yawMdeg"/> millidegrees about +y.</summary>
    /// <param name="yawMdeg">The yaw in millidegrees.</param>
    /// <returns>The quaternion.</returns>
    public static QuaternionD Yaw(int yawMdeg)
    {
        var half = yawMdeg / 1000.0 * Math.PI / 180.0 / 2.0;
        return new QuaternionD(0, Math.Sin(half), 0, Math.Cos(half));
    }

    /// <summary>A position given in whole mm, in metres.</summary>
    /// <param name="xMm">x in mm.</param>
    /// <param name="yMm">y in mm.</param>
    /// <param name="zMm">z in mm.</param>
    /// <returns>The position.</returns>
    public static Vector3d FromMm(long xMm, long yMm, long zMm) => new(xMm / 1000.0, yMm / 1000.0, zMm / 1000.0);

    /// <summary>The <see cref="BuildContext.What"/> of a Kit Piece edit: <c>kitPiece:&lt;kit&gt;/&lt;piece&gt;</c>.</summary>
    /// <param name="kit">The Kit Set.</param>
    /// <param name="piece">The piece ("auto" or a kind).</param>
    /// <returns>The name.</returns>
    public static string KitPiece(string kit, string piece) => $"kitPiece:{kit}/{piece}";

    /// <summary>The <see cref="BuildContext.What"/> of a terrain brush: <c>terrain:&lt;mode&gt;</c> (camelCase).</summary>
    /// <param name="mode">The brush mode.</param>
    /// <returns>The name.</returns>
    public static string Terrain(ToyArtEngine.Protocol.TerrainBrushMode mode)
    {
        var name = mode.ToString();
        return "terrain:" + char.ToLowerInvariant(name[0]) + name[1..];
    }
}
