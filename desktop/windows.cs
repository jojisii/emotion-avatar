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
            FileName = Path.Combine(home, "python.exe"),
            Arguments = "\"" + Path.Combine(root, "project", "desktop", "launcher.py") + "\"",
            WorkingDirectory = root,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        launch.EnvironmentVariables["PYTHONHOME"] = home;
        launch.EnvironmentVariables["PYTHONNOUSERSITE"] = "1";
        launch.EnvironmentVariables["PYTHONDONTWRITEBYTECODE"] = "1";
        launch.EnvironmentVariables["PYTHONUNBUFFERED"] = "1";
        launch.EnvironmentVariables["PYTHONUTF8"] = "1";
        launch.EnvironmentVariables["PYTHONIOENCODING"] = "utf-8";
        launch.StandardOutputEncoding = System.Text.Encoding.UTF8;
        launch.StandardErrorEncoding = System.Text.Encoding.UTF8;
        launch.EnvironmentVariables.Remove("PYTHONPATH");
        try
        {
            string logs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "EmotionAvatar");
            Directory.CreateDirectory(logs);
            launch.RedirectStandardOutput = true;
            launch.RedirectStandardError = true;
            string logName = "launcher-" + Process.GetCurrentProcess().Id + ".log";
            using (var log = new StreamWriter(Path.Combine(logs, logName)) { AutoFlush = true })
            using (var child = new Process { StartInfo = launch })
            {
                child.OutputDataReceived += (_, line) => { if (line.Data != null) lock (log) log.WriteLine(line.Data); };
                child.ErrorDataReceived += (_, line) => { if (line.Data != null) lock (log) log.WriteLine(line.Data); };
                child.Start();
                child.BeginOutputReadLine();
                child.BeginErrorReadLine();
                child.WaitForExit();
                Environment.ExitCode = child.ExitCode;
            }
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Emotion Avatar");
        }
    }
}
