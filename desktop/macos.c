#include <mach-o/dyld.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

int main(void) {
    char executable[PATH_MAX], path[PATH_MAX], python[PATH_MAX], script[PATH_MAX], home[PATH_MAX];
    uint32_t length = sizeof executable;
    if (_NSGetExecutablePath(executable, &length) || !realpath(executable, path)) {
        return 1;
    }
    *strrchr(path, '/') = '\0';
    snprintf(home, sizeof home, "%s/../Resources/runtime", path);
    snprintf(python, sizeof python, "%s/bin/python", home);
    snprintf(script, sizeof script, "%s/../Resources/project/desktop/launcher.py", path);
    setenv("PYTHONHOME", home, 1);
    setenv("PYTHONNOUSERSITE", "1", 1);
    setenv("PYTHONDONTWRITEBYTECODE", "1", 1);
    unsetenv("PYTHONPATH");
    execl(python, python, script, (char *)0);
    perror("Emotion Avatar");
    return 1;
}
