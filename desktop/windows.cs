using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class Launcher
{
    [STAThread]
    private static void Main()
    {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        string home = Path.Combine(root, "runtime");
        var launch = new ProcessStartInfo
        {
            FileName = Path.Combine(home, "pythonw.exe"),
            Arguments = "\"" + Path.Combine(root, "project", "desktop", "launcher.py") + "\"",
            WorkingDirectory = root,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        launch.EnvironmentVariables["PYTHONHOME"] = home;
        launch.EnvironmentVariables["PYTHONNOUSERSITE"] = "1";
        launch.EnvironmentVariables["PYTHONDONTWRITEBYTECODE"] = "1";
        launch.EnvironmentVariables.Remove("PYTHONPATH");
        try
        {
            Process.Start(launch);
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Emotion Avatar");
        }
    }
}
