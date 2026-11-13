#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>

/* Synthetic fixtures only. Never print file contents or probe real services. */
static void result(const char *name, int ok, int error) {
  printf("%s %s %d\n", name, ok ? "allowed" : "denied", error);
}

static void tcp(int family, const char *port, const char *name) {
  int fd = socket(family, SOCK_STREAM, 0);
  if (fd < 0) {
    result(name, 0, errno);
    return;
  }
  int status;
  if (family == AF_INET) {
    struct sockaddr_in address = {0};
    address.sin_family = AF_INET;
    address.sin_port = htons((unsigned short)atoi(port));
    inet_pton(AF_INET, "127.0.0.1", &address.sin_addr);
    status = connect(fd, (struct sockaddr *)&address, sizeof(address));
  } else {
    struct sockaddr_in6 address = {0};
    address.sin6_family = AF_INET6;
    address.sin6_port = htons((unsigned short)atoi(port));
    inet_pton(AF_INET6, "::1", &address.sin6_addr);
    status = connect(fd, (struct sockaddr *)&address, sizeof(address));
  }
  int error = status == 0 ? 0 : errno;
  close(fd);
  result(name, status == 0, error);
}

int main(int argc, char **argv) {
  if (argc != 4 && argc != 5) return 2;
  int fd = open(argv[1], O_RDONLY);
  int error = fd >= 0 ? 0 : errno;
  result("file", fd >= 0, error);
  if (fd >= 0) close(fd);
  tcp(AF_INET, argv[2], "ipv4");
  tcp(AF_INET6, argv[3], "ipv6");
  fflush(stdout);
  if (argc == 5) return 0;
  pid_t child = fork();
  if (child < 0) return 3;
  if (child == 0) {
    execl(argv[0], argv[0], argv[1], argv[2], argv[3], "child", (char *)NULL);
    _exit(4);
  }
  int status;
  if (waitpid(child, &status, 0) < 0) return 5;
  return WIFEXITED(status) ? WEXITSTATUS(status) : 6;
}
