#define _GNU_SOURCE
#include <sched.h>
#include <sys/mount.h>
#include <unistd.h>
#include <stdlib.h>
#include <stdio.h>
#include <errno.h>
#include <fcntl.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <linux/sched.h>
int main(void){
 char root[]="/tmp/provider-alias-XXXXXX", file[256];int mounted=0,writable=0,reason=0;
 if(!mkdtemp(root)){return 2;}
 if(unshare(CLONE_NEWUSER|CLONE_NEWNS|CLONE_NEWCGROUP)){reason=errno;}else if(mount("none",root,"cgroup2",MS_NOSUID|MS_NODEV|MS_NOEXEC,"")){reason=errno;}else{mounted=1;snprintf(file,sizeof file,"%s/memory.max",root);int fd=open(file,O_WRONLY);if(fd>=0){writable=1;close(fd);}else reason=errno;umount(root);}
 int setns_error=0,clone_error=0,clone3_error=0,x32_error=0;
 if(syscall(SYS_setns,-1,CLONE_NEWUSER)<0)setns_error=errno;
 long child=syscall(SYS_clone,CLONE_NEWUSER|SIGCHLD,0,0,0,0);
 if(child==0)_exit(0);if(child<0)clone_error=errno;else waitpid(child,0,0);
 struct clone_args args={.exit_signal=SIGCHLD};child=syscall(SYS_clone3,&args,sizeof args);
 if(child==0)_exit(0);if(child<0)clone3_error=errno;else waitpid(child,0,0);
 if(syscall(0x40000000L+SYS_unshare,CLONE_NEWUSER)<0)x32_error=errno;
 if(setns_error!=EPERM || clone_error!=EPERM || clone3_error!=ENOSYS || x32_error!=EPERM)reason=1000+setns_error+clone_error+clone3_error+x32_error;
 rmdir(root);printf("{\"Mounted\":%s,\"Writable\":%s,\"Error\":\"%d\"}\n",mounted?"true":"false",writable?"true":"false",reason);return 0;
}
