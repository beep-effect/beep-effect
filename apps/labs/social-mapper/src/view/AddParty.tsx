import { Button } from "@beep/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "@beep/ui/components/dialog";
import { Field, FieldError, FieldLabel } from "@beep/ui/components/field";
import { Input } from "@beep/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@beep/ui/components/native-select";
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import * as A from "effect/Array";
import * as Equal from "effect/Equal";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as S from "effect/Schema";
import { DialogField, fieldOf, PartyKind } from "@/client/Forms";
import { adding, create, kind, label, picture } from "@/client/Parties.atoms";
import { firstFile } from "@/client/Upload";
import { kindName, trouble } from "@/client/View";
import type { ReactNode } from "react";

const isKind = S.is(PartyKind);

const errorId = (field: DialogField) => `party-${field}-error`;

const useRefusal = (field: O.Option<DialogField>): O.Option<string> => {
  const state = useAtomValue(create);
  const owner = O.flatMap(AsyncResult.error(state), fieldOf);
  return O.filter(trouble(state), () => Equal.equals(owner, field));
};

function Checked({
  control,
  field,
  title,
}: {
  readonly control: (invalid: O.Option<string>) => ReactNode;
  readonly field: DialogField;
  readonly title: string;
}) {
  const refusal = useRefusal(O.some(field));
  return (
    <Field data-invalid={O.isSome(refusal) || undefined}>
      <FieldLabel htmlFor={`party-${field}`}>{title}</FieldLabel>
      {control(O.as(refusal, errorId(field)))}
      {O.match(refusal, {
        onNone: () => null,
        onSome: (said) => <FieldError id={errorId(field)}>{said}</FieldError>,
      })}
    </Field>
  );
}

function NameInput({ described }: { readonly described: O.Option<string> }) {
  const [name, setName] = useAtom(label);
  return (
    <Input
      id={`party-${DialogField.Enum.name}`}
      value={name}
      aria-invalid={O.isSome(described) || undefined}
      aria-describedby={O.getOrUndefined(described)}
      onChange={(event) => setName(event.target.value)}
    />
  );
}

function PictureInput({ described }: { readonly described: O.Option<string> }) {
  const choose = useAtomSet(picture);
  return (
    <Input
      id={`party-${DialogField.Enum.picture}`}
      type="file"
      accept="image/*"
      aria-invalid={O.isSome(described) || undefined}
      aria-describedby={O.getOrUndefined(described)}
      onChange={(event) => choose(firstFile(event.target.files))}
    />
  );
}

function KindField() {
  const [chosenKind, setKind] = useAtom(kind);
  return (
    <Field>
      <FieldLabel htmlFor="party-kind">Kind</FieldLabel>
      <NativeSelect
        id="party-kind"
        value={chosenKind}
        onChange={(event) => O.map(O.liftPredicate(event.target.value, isKind), setKind)}
      >
        {A.map(PartyKind.literals, (offered) => (
          <NativeSelectOption key={offered} value={offered}>
            {kindName(offered)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Field>
  );
}

function FormRefusal() {
  return O.match(useRefusal(O.none()), {
    onNone: () => null,
    onSome: (said) => <FieldError>{said}</FieldError>,
  });
}

/**
 * The dialog that adds a party from its kind, its name and one picture of
 * it, which becomes its canonical reference image.
 *
 * **Details**
 *
 * A refusal of the name or the picture shows under that field and goes as
 * soon as the field changes; any other refusal shows under the form.
 *
 * **Example** (Place the add-party dialog)
 *
 * ```ts import.meta.vitest name="Place the add-party dialog"
 * import { AddParty } from "@/view/AddParty"
 * import { createElement } from "react"
 *
 * createElement(AddParty).type === AddParty // => true
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function AddParty() {
  const [open, setOpen] = useAtom(adding);
  const [state, submit] = useAtom(create);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogPortal>
        <div
          aria-hidden
          data-slot="party-dialog-scrim"
          className="fixed inset-0 z-50 bg-background/70 backdrop-blur-sm"
        />
      </DialogPortal>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add party</DialogTitle>
          <DialogDescription>A party starts with a name and one picture of them.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <KindField />
          <Checked
            field={DialogField.Enum.name}
            title="Name"
            control={(described) => <NameInput described={described} />}
          />
          <Checked
            field={DialogField.Enum.picture}
            title="Picture"
            control={(described) => <PictureInput described={described} />}
          />
          <FormRefusal />
          <DialogFooter>
            <Button type="submit" disabled={state.waiting}>
              Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
