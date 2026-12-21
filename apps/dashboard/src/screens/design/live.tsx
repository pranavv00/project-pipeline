"use client";
import { Check, Ellipsis, RotateCcw, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Dialog, DialogClose, Menu, Tooltip, useToast } from "../../ui/overlays";
import { Button } from "../../ui/parts";

/** The overlays, working: open each one to see its focus handling and motion. */
export function LiveOverlays() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  return (
    <div className="row">
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Resume publishing?"
        description="Booked posts for every brand upload at their slots again, starting with the next one."
        trigger={<Button>Open a dialog</Button>}
        footer={
          <>
            <DialogClose asChild>
              <Button>Keep paused</Button>
            </DialogClose>
            <Button variant="primary" onClick={() => setOpen(false)}>
              Resume publishing
            </Button>
          </>
        }
      />
      <Menu
        label="Card actions"
        trigger={
          <Button icon={Ellipsis} aria-label="Open a menu">
            Open a menu
          </Button>
        }
        items={[
          { label: "Card", heading: true },
          { label: "Run review again", icon: RotateCcw, shortcut: "V", onSelect: () => {} },
          { label: "Send back to the editor", icon: RotateCcw, onSelect: () => {} },
          {
            label: "Reject with a reason…",
            icon: X,
            shortcut: "X",
            danger: true,
            separated: true,
            onSelect: () => {},
          },
        ]}
      />
      <Tooltip content="Approve topic" shortcut="A">
        <Button variant="ghost">Hover for a tooltip</Button>
      </Tooltip>
      <Button
        icon={Check}
        onClick={() =>
          toast({
            tone: "done",
            title: "Topic approved",
            body: "India’s rules for app stores explained",
            duration: 5000,
            countdown: true,
            action: {
              label: "Undo",
              run: () =>
                toast({ tone: "neutral", title: "Undone", body: "The card is back in Needs you." }),
            },
          })
        }
      >
        Toast with undo
      </Button>
      <Button
        icon={Trash2}
        variant="quiet-danger"
        onClick={() =>
          toast({
            tone: "attention",
            title: "Not saved. The card is back where it was.",
            body: "This card changed since you opened it.",
          })
        }
      >
        Refusal toast
      </Button>
    </div>
  );
}
