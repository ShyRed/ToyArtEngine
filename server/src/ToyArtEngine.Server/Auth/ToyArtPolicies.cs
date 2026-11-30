namespace ToyArtEngine.Server.Auth;

/// <summary>Authorization policy names for <c>RequireAuthorization</c> (§9.6).</summary>
public static class ToyArtPolicies
{
    /// <summary>Any signed-in Account (guests included).</summary>
    public const string Player = "toyart:player";

    /// <summary>May read the Project (documents, assets): admin, editor, a project member, or Development editors.</summary>
    public const string ProjectViewer = "toyart:project-viewer";

    /// <summary>May write the Project: admin, global editor, project member with role editor, or Development editors (S10).</summary>
    public const string ProjectEditor = "toyart:project-editor";

    /// <summary>Global admin role.</summary>
    public const string Admin = "toyart:admin";
}
