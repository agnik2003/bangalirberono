import { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { ddmmyyyyToISO, isoToDDMMYYYY } from '../utils/dateUtils';

/**
 * Date input that always displays and accepts DD/MM/YYYY (e.g. 09/01/2027)
 * while storing/emitting standard YYYY-MM-DD values and offering a calendar picker.
 */
export default function DateInput({
  value = '',
  onChange,
  name,
  id,
  className = '',
  placeholder = 'DD/MM/YYYY',
  required = false,
  disabled = false,
  style,
  iconClassName = 'text-slate-400 hover:text-indigo-600',
  wrapperClassName = '',
}) {
  const pickerRef = useRef(null);
  const [text, setText] = useState(() => isoToDDMMYYYY(value));

  useEffect(() => {
    setText(isoToDDMMYYYY(value));
  }, [value]);

  const emitChange = (nextISO) => {
    if (onChange) {
      onChange({ target: { name, value: nextISO } });
    }
  };

  const handleTextChange = (e) => {
    const raw = e.target.value;
    if (!raw.trim()) {
      setText('');
      emitChange('');
      return;
    }

    // Format digits as DD/MM/YYYY as the user types
    const digits = raw.replace(/[^\d]/g, '').slice(0, 8);
    let formatted = digits;
    if (digits.length > 4) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    } else if (digits.length > 2) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    }
    setText(formatted);

    if (digits.length === 8) {
      const iso = ddmmyyyyToISO(formatted);
      if (iso) emitChange(iso);
    }
  };

  const handleBlur = () => {
    if (!text.trim()) {
      if (value) emitChange('');
      return;
    }
    const iso = ddmmyyyyToISO(text);
    if (iso) {
      setText(isoToDDMMYYYY(iso));
      if (iso !== value) emitChange(iso);
    } else {
      setText(isoToDDMMYYYY(value));
    }
  };

  const openPicker = () => {
    if (disabled || !pickerRef.current) return;
    try {
      if (typeof pickerRef.current.showPicker === 'function') {
        pickerRef.current.showPicker();
      } else {
        pickerRef.current.focus();
        pickerRef.current.click();
      }
    } catch {
      pickerRef.current.focus();
      pickerRef.current.click();
    }
  };

  const isoValue = /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : '';

  return (
    <div className={`relative flex items-center ${wrapperClassName}`}>
      <input
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        value={text}
        onChange={handleTextChange}
        onBlur={handleBlur}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        maxLength={10}
        style={style}
        className={`${className} pr-8`}
      />
      <button
        type="button"
        onClick={openPicker}
        disabled={disabled}
        tabIndex={-1}
        aria-label="Open calendar"
        className={`absolute right-2.5 flex items-center justify-center transition-colors ${iconClassName} ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <Calendar size={14} />
      </button>
      <input
        ref={pickerRef}
        type="date"
        value={isoValue}
        onChange={(e) => {
          const next = e.target.value;
          setText(isoToDDMMYYYY(next));
          emitChange(next);
        }}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      />
    </div>
  );
}
