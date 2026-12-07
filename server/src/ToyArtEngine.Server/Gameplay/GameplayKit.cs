namespace ToyArtEngine.Server.Gameplay;

/// <summary>
/// Server-tracked int32 Flags of one scope (M16 contract §18.4, ADR 0104): the Game World's
/// (<see cref="IGameRoom.Flags"/>, persisted with it) or one Player's (<see cref="IRoomPlayer.Flags"/>,
/// in the Player Save; a guest seat shares its primary Player's). Changes reach clients in <c>FlagsChanged</c> at
/// the end of the Tick. Room thread only.
/// </summary>
public interface IWorldFlags
{
    /// <summary>The value of <paramref name="name"/>; 0 when it was never set.</summary>
    /// <param name="name">The Flag name.</param>
    /// <returns>The value.</returns>
    [System.Diagnostics.CodeAnalysis.SuppressMessage("Naming", "CA1716:Identifiers should not match keywords", Justification = "The M16 contract API name.")]
    int Get(string name);

    /// <summary>Sets <paramref name="name"/> to <paramref name="value"/>.</summary>
    /// <param name="name">The Flag name (camelCase segments joined by dots, at most 64 characters).</param>
    /// <param name="value">The value.</param>
    /// <exception cref="Diagnostics.ToyArtException">TAE8975 for an invalid name or a 257th Flag in the scope; nothing changed.</exception>
    [System.Diagnostics.CodeAnalysis.SuppressMessage("Naming", "CA1716:Identifiers should not match keywords", Justification = "The M16 contract API name.")]
    void Set(string name, int value);

    /// <summary>Adds <paramref name="delta"/> (saturating at the int32 limits).</summary>
    /// <param name="name">The Flag name.</param>
    /// <param name="delta">The change.</param>
    /// <returns>The new value.</returns>
    /// <exception cref="Diagnostics.ToyArtException">TAE8975 like <see cref="Set"/>.</exception>
    int Add(string name, int delta);

    /// <summary>Every Flag of the scope that was set, by name.</summary>
    IReadOnlyDictionary<string, int> All { get; }
}

/// <summary>
/// World Transformation Events of a Room (M16 contract §15, §18.4, ADR 0108): started on the server
/// clock for every member in the same Tick; late joiners skip to the end state. Room thread only.
/// </summary>
public interface IWorldTransformations
{
    /// <summary>
    /// Starts <paramref name="transformationId"/> for every member in this Tick: sets its world Flag and
    /// sends <c>WorldTransformationStarted</c>. False when the Flag is already set (idempotent).
    /// </summary>
    /// <param name="transformationId">The <c>worldTransformation</c> Asset ID (<c>transformation.&lt;name&gt;</c>).</param>
    /// <returns>True when it started.</returns>
    /// <exception cref="Diagnostics.ToyArtException">TAE8976 when the Project content has no such document.</exception>
    bool Start(string transformationId);

    /// <summary>The transformations whose length has not passed yet, in start order.</summary>
    IReadOnlyList<string> Running { get; }
}

/// <summary>How <see cref="IRoomEntities.Spawn"/> creates a transient networked Entity.</summary>
/// <param name="Delegated">A Player simulates it (<c>simulation: "delegated"</c>); false: the server holds it (Owner 0).</param>
/// <param name="Transferable">Players may request its ownership.</param>
/// <param name="StableIdPrefix">The start of its Stable ID (<c>&lt;prefix&gt;-&lt;n&gt;</c>); null: <c>t</c>.</param>
public sealed record SpawnOptions(bool Delegated = true, bool Transferable = false, string? StableIdPrefix = null);

/// <summary>What a build asks for (M16 contract §18.4), for <see cref="IBuildRules"/>.</summary>
/// <param name="Room">The Room.</param>
/// <param name="Player">The building Player.</param>
/// <param name="What">
/// The Prefab's Asset ID (<c>BuildPlace</c>, <c>BuildRemove</c>), <c>kitPiece:&lt;kit&gt;/&lt;piece&gt;</c>
/// (<c>EditKitPiece</c>) or <c>terrain:&lt;mode&gt;</c> (<c>EditTerrain</c>).
/// </param>
/// <param name="Position">Where, in metres.</param>
/// <param name="Removing">True for a removal (refunds).</param>
public sealed record BuildContext(IGameRoom Room, IRoomPlayer Player, string What, Vector3d Position, bool Removing)
{
    /// <summary>
    /// A removal's recorded charge: the <c>AddBuildable</c> cost of <see cref="What"/> when the
    /// removed build was charged (a removal's <see cref="What"/> is the one recorded then). The
    /// default rules refund exactly this. Null on a build. The engine calls
    /// <see cref="IBuildRules.Refund"/> only for builds a Player was charged for, never for Rule
    /// Handler or editor placements.
    /// </summary>
    public IReadOnlyList<(string ItemId, int Count)>? Charged { get; init; }
}

/// <summary>
/// The Game's build rules (M16 contract §18.4): cost checks, charges and refunds of Build Mode. The
/// default charges the cost registered with <c>AddBuildable</c>; <c>AddBuildRules</c> replaces it.
/// Called on the Room thread.
/// </summary>
public interface IBuildRules
{
    /// <summary>Decides whether the build may happen.</summary>
    /// <param name="context">The build.</param>
    /// <returns>Null when allowed, else the Game error the action answers with.</returns>
    ValueTask<GameError?> CheckAsync(BuildContext context);

    /// <summary>Charges the build after it happened.</summary>
    /// <param name="context">The build.</param>
    void Charge(BuildContext context);

    /// <summary>Refunds a removal after it happened.</summary>
    /// <param name="context">The removal.</param>
    void Refund(BuildContext context);
}
