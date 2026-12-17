// Serial queue replacement for running Klipper in the browser (Pyodide, no threads).
// Klipper "batch mode" writes MCU commands to a file. Here there is no MCU and no file:
// messages are counted and freed. Same API as klippy/chelper/serialqueue.c (GPLv3).
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include "compiler.h"
#include "list.h"
#include "msgblock.h"
#include "serialqueue.h"

struct serialqueue {
    struct clock_estimate ce;
    unsigned int msgs, bytes;
    double wire_freq;
    int receive_window;
};
struct command_queue { int dummy; };

struct serialqueue * __visible
serialqueue_alloc(int serial_fd, char serial_fd_type, int client_id, char name[16])
{
    struct serialqueue *sq = calloc(1, sizeof(*sq));
    return sq;
}
void __visible serialqueue_exit(struct serialqueue *sq) { }
void __visible serialqueue_free(struct serialqueue *sq) { free(sq); }
struct command_queue * __visible serialqueue_alloc_commandqueue(void)
{ return calloc(1, sizeof(struct command_queue)); }
void __visible serialqueue_free_commandqueue(struct command_queue *cq) { free(cq); }
void serialqueue_add_fastreader(struct serialqueue *sq, struct fastreader *fr) { }
void serialqueue_rm_fastreader(struct serialqueue *sq, struct fastreader *fr) { }
void
serialqueue_send_batch(struct serialqueue *sq, struct command_queue *cq, struct list_head *msgs)
{
    struct queue_message *qm;
    while (!list_empty(msgs)) {
        qm = list_first_entry(msgs, struct queue_message, node);
        list_del(&qm->node);
        sq->msgs++; sq->bytes += qm->len;
        message_free(qm);
    }
}
void
serialqueue_send_one(struct serialqueue *sq, struct command_queue *cq, struct queue_message *qm)
{
    sq->msgs++; sq->bytes += qm->len;
    message_free(qm);
}
void __visible
serialqueue_send(struct serialqueue *sq, struct command_queue *cq, uint8_t *msg, int len,
                 uint64_t min_clock, uint64_t req_clock, uint64_t notify_id)
{
    sq->msgs++; sq->bytes += len;
}
void __visible
serialqueue_pull(struct serialqueue *sq, struct pull_queue_message *pqm)
{ pqm->len = -1; }
void __visible serialqueue_set_wire_frequency(struct serialqueue *sq, double f) { sq->wire_freq = f; }
void __visible serialqueue_set_receive_window(struct serialqueue *sq, int w) { sq->receive_window = w; }
void __visible
serialqueue_set_clock_est(struct serialqueue *sq, double est_freq, double conv_time, uint64_t conv_clock)
{ clock_fill(&sq->ce, est_freq, conv_time, conv_clock); }
void serialqueue_get_clock_est(struct serialqueue *sq, struct clock_estimate *ce)
{ memcpy(ce, &sq->ce, sizeof(*ce)); }
void __visible
serialqueue_get_stats(struct serialqueue *sq, char *buf, int len)
{ snprintf(buf, len, "bytes_write=%u bytes_read=0 msgs=%u", sq->bytes, sq->msgs); }
int __visible
serialqueue_extract_old(struct serialqueue *sq, int sentq, struct pull_queue_message *q, int max)
{ return 0; }

// "free" from the C library, for Python (cffi cannot see libc symbols of a side module)
void __visible web_free(void *p) { free(p); }
